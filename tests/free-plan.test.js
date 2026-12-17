import { test, beforeEach, afterEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createMask } from '../src/mask.js';
import { createPace } from '../src/pace.js';
import { apiKey, isFree, limitsOf, modelsFor, needsKey, quotaOf, quotaReset, quotaStart } from '../src/plan.js';
import { QuotaError, bePatient, embedOne, firstAnswer, generateJson, readLimit, sayError, setClientForTests } from '../src/genai.js';
import { defaultSettings, validateSetting } from '../src/settings.js';

const RESUME = {
  name: 'Robin O\'Neil', email: 'robin@example.com', phone: '+27 21 000 0000', linkedin: 'linkedin.com/in/robin-oneil', location: 'Cape Town, South Africa',
  yearsOfExperience: 9, summary: 'Engineer with 9 years, now at Acme Pay.',
  experience: [
    { title: 'Senior Engineer', company: 'Acme Pay (contract)', from: '2022', to: 'now', highlights: ['Built payouts at Acme Pay.'] },
    { title: 'Engineer', company: 'Acme', from: '2018', to: '2022', highlights: ['Built things.'] },
  ],
  education: [{ degree: 'BSc', institution: 'University of Examples' }],
  certifications: [{ name: 'Cloud', credentialId: 'ABC-123-XYZ' }],
};

// --- environment: each test says which keys there are ------------------------------------------------

const VARS = ['GEMINI_API_KEY', 'GEMINI_API_KEY_FREE_TIER', 'NAVLEN_DEMO', 'RESUME_FILE'];
const saved = Object.fromEntries(VARS.map((k) => [k, process.env[k]]));
const folder = mkdtempSync(join(tmpdir(), 'navlen-test-'));
writeFileSync(join(folder, 'resume.json'), JSON.stringify(RESUME));
const keys = (env) => { for (const k of VARS) { if (env[k] === undefined) delete process.env[k]; else process.env[k] = env[k]; } };
const FREE = { GEMINI_API_KEY_FREE_TIER: 'free-key', GEMINI_API_KEY: 'paid-key', RESUME_FILE: join(folder, 'resume.json') };
beforeEach(() => keys(FREE));
afterEach(() => { keys(saved); setClientForTests(null); });
after(() => rmSync(folder, { recursive: true, force: true }));

/** A clock that jumps ahead instead of waiting. */
function testClock(start = Date.parse('2026-12-11T04:00:00Z')) {
  let at = start;
  return { now: () => at, sleep: async (ms) => { at += ms; }, waited: () => at - start };
}
const refusal = (details) => Object.assign(new Error(JSON.stringify({ error: { code: 429, details } })), { status: 429 });
const dayUsedUp = () => refusal([{ '@type': 'type.googleapis.com/google.rpc.QuotaFailure', violations: [{ quotaId: 'GenerateRequestsPerDayPerProjectPerModel-FreeTier' }] }]);
const minuteUsedUp = (seconds) => refusal([
  { '@type': 'type.googleapis.com/google.rpc.QuotaFailure', violations: [{ quotaId: 'GenerateRequestsPerMinutePerProjectPerModel-FreeTier' }] },
  { '@type': 'type.googleapis.com/google.rpc.RetryInfo', retryDelay: `${seconds}s` },
]);
/** A client whose answers, or errors, come from a list. */
function fakeClient(answers) {
  const sent = [];
  const answer = (params) => {
    sent.push(params);
    const next = answers.length > 1 ? answers.shift() : answers[0];
    if (next instanceof Error) throw next;
    return next;
  };
  return { sent, models: { generateContent: async (p) => answer(p), embedContent: async (p) => answer(p) } };
}

// --- which key and which models ----------------------------------------------------------------------

test('a free key is used for everything, and the paid one only when there is no free one', () => {
  assert.equal(isFree(), true);
  assert.equal(apiKey(), 'free-key');
  keys({ GEMINI_API_KEY: 'paid-key', GEMINI_API_KEY_FREE_TIER: ' ' });
  assert.equal(isFree(), false);
  assert.equal(apiKey(), 'paid-key');
  keys({});
  assert.throws(apiKey, /GEMINI_API_KEY_FREE_TIER/);
  assert.deepEqual([needsKey(), isFree()], [true, true], 'without a key nothing is called paid');
  keys({ NAVLEN_DEMO: '1' });
  assert.deepEqual([needsKey(), isFree()], [false, true], 'the demo shows the free plan');
});

test('each job has models of its own on the free plan, with a backup last', () => {
  const settings = defaultSettings();
  assert.deepEqual(modelsFor('full', settings), { own: ['gemini-3.8-flash', 'gemini-3.6-flash'], backup: ['gemini-3.5-flash-lite'] });
  assert.deepEqual(modelsFor('embed', settings).backup, [], 'another model gives other vectors');
  assert.deepEqual(modelsFor('letter', settings).own, ['gemini-4-hydrogen', 'gemini-3-flash-preview'], 'a new letter: the best model, then the usual one');
  const own = ['full', 'second', 'write', 'quick'].flatMap((job) => settings[`free.${job}`]);
  assert.equal(new Set(own).size, own.length, 'no two jobs share the quota of one model');
  for (const model of [...own, ...settings['free.backup']]) assert.ok(limitsOf(model).rpd >= 20, `${model} has a known free limit`);
  keys({ GEMINI_API_KEY: 'paid-key' });
  assert.deepEqual(modelsFor('full', settings), { own: ['gemini-3-flash-preview'], backup: [] });
  assert.deepEqual(modelsFor('second', settings).own, ['gemini-3.1-pro-preview']);
});

test('limits can be corrected in Settings', () => {
  assert.deepEqual(limitsOf('gemini-3.8-flash', { 'free.limits': { 'gemini-3.8-flash': { rpd: 50 } } }), { rpm: 5, tpm: 250_000, rpd: 50 });
  assert.equal(limitsOf('some-new-model').rpd, 20);
  assert.deepEqual(validateSetting('free.limits', '{"m": {"rpd": 50}}'), { m: { rpd: 50 } });
  assert.throws(() => validateSetting('free.limits', '{"m": {"rpd": "many"}}'), /whole numbers/);
  assert.deepEqual(validateSetting('free.full', 'gemini-3.8-flash, gemini-3.6-flash'), ['gemini-3.8-flash', 'gemini-3.6-flash']);
  assert.throws(() => validateSetting('free.full', ''), /model ids/);
});

// --- the free day ------------------------------------------------------------------------------------

test('the free day runs from midnight to midnight Pacific time, also when the clocks change', () => {
  const iso = (d) => d.toISOString();
  // Winter: midnight Pacific is 08:00 UTC, so 10:00 in Johannesburg.
  assert.equal(iso(quotaReset(new Date('2026-12-11T04:00:00Z'))), '2026-12-11T08:00:00.000Z');
  assert.equal(iso(quotaStart(new Date('2026-12-11T04:00:00Z'))), '2026-12-10T08:00:00.000Z');
  assert.equal(iso(quotaReset(new Date('2026-12-11T08:00:00Z'))), '2026-12-12T08:00:00.000Z');
  assert.equal(iso(quotaReset(new Date('2026-07-01T12:00:00Z'))), '2026-07-02T07:00:00.000Z');
  // 8 March 2026 has 23 hours there, and 1 November 25.
  assert.equal(iso(quotaReset(new Date('2026-03-08T20:00:00Z'))), '2026-03-09T07:00:00.000Z');
  assert.equal(iso(quotaStart(new Date('2026-03-08T20:00:00Z'))), '2026-03-08T08:00:00.000Z');
  assert.equal(iso(quotaReset(new Date('2026-11-01T07:30:00Z'))), '2026-11-02T08:00:00.000Z');
});

test('the quota is counted per job, over its own models, and the backup by itself', () => {
  const calls = { 'gemini-3.8-flash': Infinity, 'gemini-3.6-flash': 10, 'gemini-3.5-flash-lite': 3, 'gemini-3.1-flash-lite': 21 };
  const { resetsAt, jobs } = quotaOf(calls, defaultSettings(), new Date('2026-12-11T04:00:00Z'));
  assert.equal(resetsAt, '2026-12-11T08:00:00.000Z');
  const by = Object.fromEntries(jobs.map((j) => [j.key, j]));
  assert.deepEqual([by.full.used, by.full.limit], [30, 40]);
  assert.deepEqual([by.second.used, by.second.limit], [0, 20]);
  assert.deepEqual([by.quick.used, by.quick.limit], [21, 500]);
  assert.deepEqual([by.embed.used, by.embed.limit], [0, 1000]);
  assert.deepEqual([by.backup.used, by.backup.limit], [3, 500]);
});

// --- keeping to the limits ---------------------------------------------------------------------------

test('calls wait for their minute', async () => {
  const clock = testClock();
  const inTurn = createPace(clock);
  const limits = { rpm: 5, tpm: 1000 };
  for (let i = 0; i < 5; i++) await inTurn('m', 10, limits);
  assert.equal(clock.waited(), 0, 'the first five go at once');
  await inTurn('m', 10, limits);
  assert.ok(clock.waited() >= 60_000, 'the sixth waits for the next minute');
  const before = clock.waited();
  await inTurn('another-model', 10, limits);
  assert.equal(clock.waited(), before, 'another model has its own line');
});

test('calls wait for room for their tokens, and one that is too large goes alone', async () => {
  const clock = testClock();
  const inTurn = createPace(clock);
  const limits = { rpm: 100, tpm: 1000 };
  await inTurn('m', 600, limits);
  await inTurn('m', 300, limits);
  assert.equal(clock.waited(), 0);
  await inTurn('m', 300, limits);
  assert.ok(clock.waited() >= 60_000);
  await Promise.all([inTurn('big', 5000, limits), inTurn('big', 10, limits)]);
});

test('a refusal says whether the minute or the day is used up', () => {
  assert.deepEqual(readLimit(dayUsedUp()), { day: true });
  assert.deepEqual(readLimit(minuteUsedUp(12)), { waitMs: 12_500 });
  assert.deepEqual(readLimit(Object.assign(new Error('slow down'), { status: 429 })), { waitMs: 15_000 });
  assert.equal(readLimit(Object.assign(new Error('overloaded'), { status: 503 })), null);
});

test('a full minute is waited out; a used-up day ends at once and is remembered', async () => {
  const clock = testClock();
  const client = fakeClient([minuteUsedUp(12), { text: '{"ok":1}' }]);
  setClientForTests(client, clock);
  assert.equal((await generateJson('m1', 'p')).text, '{"ok":1}');
  assert.equal(client.sent.length, 2);
  assert.ok(clock.waited() >= 12_000);

  const out = fakeClient([dayUsedUp()]);
  setClientForTests(out, testClock());
  await assert.rejects(() => generateJson('m1', 'p'), (e) => e instanceof QuotaError && /used up\. It fills up again at \d\d:\d\d\.$/.test(e.message));
  await assert.rejects(() => generateJson('m1', 'p'), QuotaError);
  assert.equal(out.sent.length, 1, 'the second time nothing is sent');
});

test('a paid key is never paced, and its refusals come through as they are', async () => {
  keys({ GEMINI_API_KEY: 'paid-key' });
  const client = fakeClient([dayUsedUp()]);
  setClientForTests(client, testClock());
  await assert.rejects(() => generateJson('m1', 'p'), (e) => !(e instanceof QuotaError) && e.status === 429);
});

// --- when a model is too busy ------------------------------------------------------------------------

const busy = () => Object.assign(new Error('{"error":{"code":503,"message":"This model is currently experiencing high demand."}}'), { status: 503 });
/** An attempt whose outcome depends on the model and the time; it keeps what was asked, and when. */
function models(clock, outcome) {
  const asked = [];
  const attempt = async (model) => {
    asked.push(`${model}@${Math.round(clock.waited() / 1000)}`);
    const result = outcome(model, clock.waited() / 1000);
    if (result instanceof Error) throw result;
    return result;
  };
  return { asked, attempt };
}

test('when a model is too busy the next one answers at once, and the busy one rests', async () => {
  const clock = testClock();
  setClientForTests(null, clock);
  const { asked, attempt } = models(clock, (m, s) => (m === 'a' && s < 10 ? busy() : m));
  const list = { own: ['a', 'b'], backup: ['c'] };
  assert.equal(await firstAnswer(list, attempt), 'b');
  assert.equal(await firstAnswer(list, attempt), 'b');
  await clock.sleep(16_000);
  assert.equal(await firstAnswer(list, attempt), 'a', 'after its rest it is first again');
  assert.deepEqual(asked, ['a@0', 'b@0', 'b@0', 'a@16']);
});

test('you get the backup at once; a run waits for the better models first', async () => {
  const list = { own: ['a', 'b'], backup: ['c'] };
  const outcome = (m, s) => (m !== 'c' && s < 20 ? busy() : m);
  let clock = testClock();
  setClientForTests(null, clock);
  assert.equal(await firstAnswer(list, models(clock, outcome).attempt), 'c');
  assert.equal(clock.waited(), 0);

  clock = testClock();
  setClientForTests(null, clock);
  bePatient();
  const { asked, attempt } = models(clock, outcome);
  assert.equal(await firstAnswer(list, attempt), 'a');
  assert.deepEqual(asked, ['a@0', 'b@0', 'a@15', 'b@15', 'a@45'], 'each rest is twice as long');
});

test('when the backup is busy too, you wait a little before it gives up', async () => {
  const list = { own: ['a'], backup: ['c'] };
  let clock = testClock();
  setClientForTests(null, clock);
  const soon = models(clock, (m, s) => (m === 'a' || s < 20 ? busy() : m));
  assert.equal(await firstAnswer(list, soon.attempt), 'c');
  assert.deepEqual(soon.asked, ['a@0', 'c@0', 'c@15', 'c@45']);

  clock = testClock();
  setClientForTests(null, clock);
  const never = models(clock, busy);
  await assert.rejects(() => firstAnswer(list, never.attempt), (e) => e.status === 503);
  assert.ok(clock.waited() <= 60_000);
});

test('when every model is still resting it tries one anyway', async () => {
  const clock = testClock();
  setClientForTests(null, clock);
  const list = { own: ['a'], backup: ['c'] };
  const { asked, attempt } = models(clock, (m, s) => (s < 60 ? busy() : m));
  await assert.rejects(() => firstAnswer(list, attempt), (e) => e.status === 503);
  await assert.rejects(() => firstAnswer(list, attempt), (e) => e.status === 503);
  const before = asked.length;
  await clock.sleep(15_000);
  assert.equal(await firstAnswer(list, attempt), 'c');
  assert.equal(asked.length, before + 1);
});

test('a busy day doesn\'t burn the free calls', async () => {
  const clock = testClock();
  setClientForTests(null, clock);
  bePatient();
  const { asked, attempt } = models(clock, (m) => (m === 'c' ? 'c' : busy()));
  for (let i = 0; i < 30; i++) {
    assert.equal(await firstAnswer({ own: ['a', 'b'], backup: ['c'] }, attempt), 'c');
    await clock.sleep(10_000);
  }
  assert.ok(asked.filter((x) => x.startsWith('a')).length <= 10, `30 jobs asked the busy model ${asked.filter((x) => x.startsWith('a')).length} times`);
});

test('used-up models make way, and when all are used up it says when to come back', async () => {
  const clock = testClock();
  setClientForTests(null, clock);
  const { attempt } = models(clock, (m) => (m === 'c' ? 'c' : new QuotaError()));
  assert.equal(await firstAnswer({ own: ['a', 'b'], backup: ['c'] }, attempt), 'c');
  await assert.rejects(() => firstAnswer({ own: ['a', 'b'] }, attempt), QuotaError);
});

test('an unreadable answer gets one more try, and a model that is gone makes way', async () => {
  const clock = testClock();
  setClientForTests(null, clock);
  const { asked, attempt } = models(clock, (m) => (m === 'a' ? new SyntaxError('not JSON') : m === 'b' ? Object.assign(new Error('gone'), { status: 404 }) : m));
  assert.equal(await firstAnswer({ own: ['a', 'b', 'c'] }, attempt), 'c');
  assert.deepEqual(asked, ['a@0', 'a@0', 'b@0', 'c@0']);
});

test('errors are said in a sentence, not as JSON', () => {
  assert.match(sayError(busy()), /^Google's AI is too busy right now/);
  assert.match(sayError(new TypeError('fetch failed')), /can't be reached/);
  assert.equal(sayError(Object.assign(new Error('{"error":{"message":"API key not valid."}}'), { status: 400 })), "Google doesn't accept the Gemini key in .env: API key not valid.");
  assert.equal(sayError(new Error('plain')), 'plain');
});

// --- what Google gets to see -------------------------------------------------------------------------

test('names, contact details, employers and schools go out as stand-ins and come back', () => {
  const mask = createMask([RESUME]);
  const sent = mask.hide(JSON.stringify(RESUME));
  for (const real of ['Robin', 'example.com', '000 0000', 'linkedin.com', 'Acme', 'University of Examples', 'ABC-123']) assert.ok(!sent.includes(real), `${real} stays here`);
  assert.match(sent, /"name":"CANDIDATE_NAME"/);
  assert.match(sent, /now at EMPLOYER_1\./, 'in running text too');
  assert.match(sent, /"company":"EMPLOYER_2"/);
  assert.match(sent, /Cape Town/, 'the visa rules need the place');
  assert.equal(
    JSON.parse(mask.reveal('{"letter": "At EMPLOYER_1 I built payouts.\\n\\nBest regards,\\nCANDIDATE_NAME"}')).letter,
    "At Acme Pay I built payouts.\n\nBest regards,\nRobin O'Neil",
  );
  assert.equal(mask.reveal('"[Your Name], then [Name]"'), '"Robin O\'Neil, then Robin O\'Neil"');
  assert.equal(mask.reveal('"a candidate phone screen"'), '"a candidate phone screen"');
  assert.equal(mask.reveal('"At Employer 2, and at EMPLOYER_1\'s office"'), '"At Acme, and at Acme Pay\'s office"');
});

test('a name at the start of a line is hidden and comes back, also inside JSON', () => {
  const mask = createMask([RESUME]);
  const letter = "Best regards,\nRobin O'Neil\nAcme Pay\tAcme";
  assert.equal(mask.hide(letter), 'Best regards,\nCANDIDATE_NAME\nEMPLOYER_1\tEMPLOYER_2');
  const sent = mask.hide(JSON.stringify({ letter }));
  assert.equal(JSON.parse(sent).letter, 'Best regards,\nCANDIDATE_NAME\nEMPLOYER_1\tEMPLOYER_2');
  assert.equal(JSON.parse(mask.reveal(sent)).letter, letter);
});

test('a name inside another word is left alone, and a tenth employer is not the first', () => {
  const many = { ...RESUME, experience: Array.from({ length: 12 }, (_, i) => ({ company: `Firm ${String.fromCharCode(65 + i)}` })) };
  const mask = createMask([many]);
  assert.equal(mask.hide('Firm J and Firm A, Firm Accounting'), 'EMPLOYER_10 and EMPLOYER_1, Firm Accounting');
  assert.equal(mask.reveal('"EMPLOYER_10, EMPLOYER_1, EMPLOYER_12"'), '"Firm J, Firm A, Firm L"');
});

test('a name with a quote in it survives the JSON around it', () => {
  const mask = createMask([{ ...RESUME, name: 'Robin "Rob" Neil' }]);
  assert.ok(!mask.hide(JSON.stringify({ name: 'Robin "Rob" Neil' })).includes('Rob'));
  assert.equal(JSON.parse(mask.reveal('{"a": "CANDIDATE_NAME"}')).a, 'Robin "Rob" Neil');
});

test('on the free plan every call is masked; with a paid key nothing changes', async () => {
  const client = fakeClient([{ text: '{"letter": "Yours, CANDIDATE_NAME"}', embeddings: [{ values: [1] }] }]);
  setClientForTests(client, testClock());
  const prompt = 'Help Robin O\'Neil, who worked at Acme Pay.';
  assert.equal((await generateJson('m', prompt)).text, '{"letter": "Yours, Robin O\'Neil"}');
  assert.match(client.sent[0].contents, /Help CANDIDATE_NAME, who worked at EMPLOYER_1\.$/);
  assert.match(client.sent[0].contents, /stand-ins/, 'and the model is told');
  await embedOne('m', prompt);
  assert.equal(client.sent[1].contents, 'Help CANDIDATE_NAME, who worked at EMPLOYER_1.');

  keys({ GEMINI_API_KEY: 'paid-key' });
  await generateJson('m', prompt);
  assert.equal(client.sent[2].contents, prompt);
});
