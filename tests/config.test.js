import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateSetting, defaultSettings, SETTING_DEFS, SettingError } from '../src/settings.js';
import { isRunDue, MAX_ATTEMPTS_PER_DAY, timesInARow } from '../src/schedule.js';
import { databaseTrouble } from '../src/db.js';
import { describeTaskResult } from '../src/schedule-status.js';
import { compileRules, validateRule, setActiveRules, ruleSource } from '../src/rules.js';
import { DEFAULT_FILTER_RULES } from '../src/rule-defaults.js';
import { filterJob } from '../src/filters.js';
import { classifyRole } from '../src/relevance.js';
import { cleanQuery, cleanBoard, cleanRule, ConfigError } from '../src/config-store.js';
import { fetchBoards } from '../src/sources/collect.js';
import { isKnownSponsor, buildQuickPrompt } from '../src/gemini.js';
import { normalizeCompany } from '../src/ranking.js';

// --- settings ----------------------------------------------------------------------------

test('settings: every default passes its own validation', () => {
  for (const [key, value] of Object.entries(defaultSettings())) {
    assert.deepEqual(validateSetting(key, value), value, key);
  }
});

test('settings: numbers are range-checked and parsed from form strings', () => {
  assert.equal(validateSetting('run.fullScoreBudget', '45'), 45);
  assert.throws(() => validateSetting('run.fullScoreBudget', 500), /between 0 and 200/);
  assert.throws(() => validateSetting('run.fullScoreBudget', 2.5), /whole number/);
  assert.throws(() => validateSetting('run.fullScoreBudget', 'abc'), SettingError);
  assert.equal(validateSetting('run.dailyBudgetUsd', '1.25'), 1.25);
});

test('settings: booleans, times, lists, urls and prices are normalized', () => {
  assert.equal(validateSetting('quick.enabled', 'false'), false);
  assert.throws(() => validateSetting('quick.enabled', 'yes'), /true or false/);
  assert.equal(validateSetting('schedule.time', ' 07:30 '), '07:30');
  assert.throws(() => validateSetting('schedule.time', '7:30pm'), /like 09:00/);
  assert.deepEqual(validateSetting('sources.adzunaCountries', 'GB, us,gb,  de'), ['gb', 'us', 'de']);
  assert.throws(() => validateSetting('sources.adzunaCountries', 'gb, usa'), /two-letter/);
  assert.equal(validateSetting('app.dashboardUrl', 'http://localhost:5173/'), 'http://localhost:5173');
  assert.throws(() => validateSetting('app.dashboardUrl', 'javascript:alert(1)'), /http/);
  assert.equal(validateSetting('digest.to', ''), '');
  assert.throws(() => validateSetting('digest.to', 'not-an-email'), /email/);
  assert.deepEqual(validateSetting('models.pricing', '{"x-model": {"input": 0.1, "output": 0.4}}'), { 'x-model': { input: 0.1, output: 0.4 } });
  assert.throws(() => validateSetting('models.pricing', '{"x-model": {"input": "cheap"}}'), /numeric/);
  assert.throws(() => validateSetting('no.such.setting', 1), /unknown setting/);
});

test('settings: every setting has a label and a group', () => {
  for (const [key, def] of Object.entries(SETTING_DEFS)) {
    assert.ok(def.label && def.group, key);
  }
});

// --- schedule ----------------------------------------------------------------------------

const at = (hhmm) => new Date(`2026-12-09T${hhmm}:00`);

test('isRunDue: waits for the scheduled time, then runs once a day', () => {
  const base = { enabled: true, time: '09:00' };
  assert.equal(isRunDue({ ...base, now: at('08:59'), runsToday: [] }).due, false);
  assert.equal(isRunDue({ ...base, now: at('09:00'), runsToday: [] }).due, true);
  assert.equal(isRunDue({ ...base, now: at('15:00'), runsToday: [] }).due, true, 'a PC that was off at 9 catches up');
  const done = isRunDue({ ...base, now: at('15:00'), runsToday: [{ id: 7, status: 'partial', ageSeconds: 3600 }] });
  assert.equal(done.due, false);
  assert.match(done.reason, /already ran today/);
  assert.equal(isRunDue({ ...base, enabled: false, now: at('15:00'), runsToday: [] }).due, false);
});

test('isRunDue: never overlaps a live run, retries failures up to the limit', () => {
  const base = { enabled: true, time: '09:00', now: at('12:00') };
  assert.equal(isRunDue({ ...base, runsToday: [{ id: 1, status: 'running', ageSeconds: 600 }] }).due, false);
  // A "running" row hours old is a dead process: it counts as a failed attempt.
  const retry = isRunDue({ ...base, runsToday: [{ id: 1, status: 'running', ageSeconds: 3 * 3600 }] });
  assert.equal(retry.due, true);
  assert.match(retry.reason, /retrying/);
  const failed = Array.from({ length: MAX_ATTEMPTS_PER_DAY }, (_, i) => ({ id: i + 1, status: 'failed', ageSeconds: 3600 }));
  const gaveUp = isRunDue({ ...base, runsToday: failed });
  assert.equal(gaveUp.due, false);
  assert.match(gaveUp.reason, /gave up/);
});

// --- filter rules ------------------------------------------------------------------------

test('rules: a word rule matches whole words only, a phrase allows any spacing', () => {
  const r = compileRules([
    { kind: 'title_exclude', pattern: 'intern', is_regex: 0 },
    { kind: 'title_exclude', pattern: 'entry level', is_regex: 0 },
  ]).title_exclude;
  assert.ok(r.test('Software Engineering Intern 2027'));
  assert.ok(r.test('Frontend Engineer (Intern)'));
  assert.ok(!r.test('Senior Engineer, Internal Tools'));
  assert.ok(!r.test('Backend Engineer, Internationalisation'));
  assert.ok(r.test('ENTRY   LEVEL developer'));
});

test('rules: word rules with hyphens compile (the shipped entry-level rule)', () => {
  assert.equal(validateRule({ kind: 'title_exclude', pattern: 'entry-level', is_regex: 0 }), null);
  const r = compileRules([{ kind: 'title_exclude', pattern: 'entry-level', is_regex: 0 }]).title_exclude;
  assert.ok(r.test('Entry-Level Software Engineer'));
  assert.ok(!r.test('Senior Engineer, entry level not required'));
  assert.ok(DEFAULT_FILTER_RULES.every((rule) => validateRule(rule) === null), 'every shipped rule compiles');
});

test('rules: regex rules run as written; bad or disabled rows are skipped', () => {
  assert.match(validateRule({ kind: 'title_exclude', pattern: '(unclosed', is_regex: 1 }), /invalid regex/);
  assert.match(validateRule({ kind: 'nope', pattern: 'x', is_regex: 0 }), /unknown rule kind/);
  assert.match(validateRule({ kind: 'title_exclude', pattern: '   ', is_regex: 0 }), /empty/);
  const c = compileRules([
    { kind: 'stack_exclude', pattern: '\\bruby\\s+on\\s+rails\\b', is_regex: 1 },
    { kind: 'stack_exclude', pattern: '(broken', is_regex: 1 },
    { kind: 'stack_exclude', pattern: 'php', is_regex: 0, enabled: 0 },
  ]);
  assert.ok(c.stack_exclude.test('Senior Ruby on Rails Engineer'));
  assert.ok(!c.stack_exclude.test('Senior PHP Engineer'));
  assert.equal(c.location_exclude, null);
  assert.equal(ruleSource({ pattern: 'a.b', is_regex: 0 }).includes('a\\.b'), true, 'word rules escape regex characters');
});

test('rules: the shipped defaults keep JS roles and drop the rest', () => {
  setActiveRules(compileRules(DEFAULT_FILTER_RULES));
  assert.ok(classifyRole('Senior Full Stack Engineer Vue.js Node.js').keep);
  assert.ok(!classifyRole('Senior iOS Developer').keep);
  assert.ok(!classifyRole('Sales Account Executive').keep);
  assert.equal(filterJob({ title: 'Werkstudent/-in (w/m/d) Frontend', location: 'Berlin' }).reason, 'excluded role keyword: werkstudent');
});

test('filterJob: rules, hidden companies and salary floor come from the run', () => {
  setActiveRules(compileRules([
    { kind: 'title_exclude', pattern: 'junior', is_regex: 0 },
    { kind: 'location_exclude', pattern: 'atlantis', is_regex: 0 },
    { kind: 'engineering_signal', pattern: 'engineer', is_regex: 0 },
  ]));
  const job = { title: 'Senior Engineer', company: 'Acme Corp', location: 'Remote', description: '' };
  assert.equal(filterJob(job).keep, true);
  assert.match(filterJob({ ...job, title: 'Junior Engineer' }).reason, /excluded role keyword: junior/);
  assert.match(filterJob({ ...job, location: 'Atlantis City' }).reason, /excluded location/);
  assert.match(filterJob(job, { hiddenCompanies: new Set(['acme corp']) }).reason, /company hidden/);
  assert.match(filterJob({ ...job, salaryMaxUsd: 20000 }, { minSalaryUsd: 30000 }).reason, /salary max/);
  assert.equal(filterJob({ ...job, salaryMaxUsd: 20000 }, { minSalaryUsd: 0 }).keep, true);
  assert.match(filterJob({ ...job, title: 'Senior Designer' }).reason, /no software engineering signals/);
  setActiveRules(compileRules(DEFAULT_FILTER_RULES));
});

// --- config input checks -------------------------------------------------------------------

test('config: searches, boards and rules are cleaned before saving', () => {
  assert.deepEqual(cleanQuery({ source: 'LinkedIn', keywords: '  senior   vue  ', location: 'Germany', params: { f_E: '4,5' } }),
    { source: 'linkedin', keywords: 'senior vue', location: 'Germany', params: { f_E: '4,5' }, enabled: true });
  assert.equal(cleanQuery({ source: 'jooble', keywords: 'x', params: { f_E: '4' } }).params, null, 'only LinkedIn takes a level');
  assert.throws(() => cleanQuery({ source: 'indeed', keywords: 'x' }), ConfigError);
  assert.throws(() => cleanQuery({ source: 'linkedin', keywords: 'x', params: { f_E: '9' } }), /1-6/);
  assert.throws(() => cleanQuery({ source: 'linkedin', keywords: ' ' }), /required/);
  assert.equal(cleanBoard({ company: 'Stripe', ats: 'Greenhouse', slug: 'stripe' }).ats, 'greenhouse');
  assert.throws(() => cleanBoard({ company: 'X', ats: 'greenhouse', slug: '../etc' }), /board id/);
  const fromAddress = (slug) => { const b = cleanBoard({ company: 'X', ats: 'greenhouse', slug }); return [b.ats, b.slug].join(' '); };
  assert.equal(fromAddress('https://jobs.ashbyhq.com/quay/1b2c?utm_source=x'), 'ashby quay', 'the address decides the type');
  assert.equal(fromAddress('jobs.lever.co/quay'), 'lever quay');
  assert.equal(fromAddress('https://job-boards.greenhouse.io/quay/jobs/12'), 'greenhouse quay');
  assert.equal(fromAddress('https://boards.greenhouse.io/embed/job_board?for=quay&b=1'), 'greenhouse quay');
  assert.throws(() => fromAddress('https://quay.example.com/careers'), /board id/);
  assert.equal(cleanRule({ kind: 'title_exclude', pattern: '  Entry   Level ' }).pattern, 'entry level');
  assert.throws(() => cleanRule({ kind: 'title_exclude', pattern: '[', is_regex: true }), /invalid regex/);
});

test('fetchBoards: reports each board, flags 404s, and keeps results when all fail', async () => {
  const boards = [{ id: 1, company: 'A', slug: 'a' }, { id: 2, company: 'B', slug: 'b' }];
  const notFound = Object.assign(new Error('HTTP 404'), { status: 404 });
  const ok = await fetchBoards(boards, async (b) => {
    if (b.id === 2) throw notFound;
    return [{ title: 'Frontend Engineer, React' }, { title: 'Node.js Developer' }];
  });
  assert.equal(ok.jobs.length, 2);
  assert.deepEqual(ok.boardResults, [{ id: 1, count: 2 }, { id: 2, error: 'HTTP 404', notFound: true }]);
  await assert.rejects(
    fetchBoards(boards, async () => { throw new Error('timeout'); }),
    (err) => err.boardResults?.length === 2 && err.boardResults.every((r) => r.notFound === false),
  );
  assert.deepEqual(await fetchBoards([], async () => []), { jobs: [], warnings: [], boardResults: [], listings: [] });
});

// --- quick scoring helpers -------------------------------------------------------------------

test('isKnownSponsor: whole words of the company name, never substrings', () => {
  const sponsors = new Set(['google', 'goldman sachs', 'booking']);
  assert.ok(isKnownSponsor('Google LLC', sponsors));
  assert.ok(isKnownSponsor('Goldman Sachs Bank USA', sponsors));
  assert.ok(!isKnownSponsor('Bookingly', sponsors));
  assert.ok(!isKnownSponsor('Goldman', sponsors));
  assert.ok(!isKnownSponsor('', sponsors));
  assert.equal(normalizeCompany('  Acme Corp '), 'acme corp');
});

test('buildQuickPrompt: lists every job and leaves out contact details', () => {
  const resume = { name: 'Test Person', email: 'a@b.c', phone: '1', linkedin: 'x', yearsOfExperience: 9, skills: { frontend: ['Vue'] } };
  const prompt = buildQuickPrompt(resume, ['[job 11] Senior Vue Engineer', '[job 12] Data Engineer']);
  assert.ok(prompt.includes('[job 11]') && prompt.includes('[job 12]'));
  assert.ok(prompt.includes('"yearsOfExperience":9'));
  for (const secret of ['Test Person', 'a@b.c', '"linkedin"']) assert.ok(!prompt.includes(secret), secret);
});

test('describeTaskResult: names Task Scheduler codes and the scheduler exit code', () => {
  assert.equal(describeTaskResult('0'), 'ok');
  assert.equal(describeTaskResult('267011'), 'not run yet');
  // schtasks may print "already running" signed or unsigned
  assert.equal(describeTaskResult('2147750687'), describeTaskResult('-2147216609'));
  assert.match(describeTaskResult('1'), /^failed \(code 1\)/);
  assert.equal(describeTaskResult(''), null);
  assert.equal(describeTaskResult(null), null);
});

test('timesInARow: how often the checks failed since the last one that worked', () => {
  const at = (h, text) => `2026-12-14 ${h}:00:02  ${text}\n`;
  const down = "nothing done: MySQL doesn't answer";
  assert.equal(timesInARow('', down), 0);
  assert.equal(timesInARow(at('09', down) + at('10', 'check: already ran today'), down), 0);
  assert.equal(timesInARow(at('08', 'scheduler error: Error: x') + '    at file.js:1\n' + at('09', down) + at('10', down) + '    at more.js:2\n' + at('11', down), 'nothing done: '), 3);
  assert.equal(timesInARow(at('09', down) + at('10', down), 'nothing done: '), 2, 'from the first line on');
});

test('databaseTrouble: only for what keeps us from MySQL', () => {
  assert.match(databaseTrouble({ fatal: true, code: 'ECONNREFUSED' }), /^MySQL doesn't answer at .*Is it running\?$/);
  assert.match(databaseTrouble({ fatal: true, code: 'ER_ACCESS_DENIED_ERROR' }), /user and password in \.env/);
  assert.equal(databaseTrouble({ code: 'ECONNREFUSED' }), null, 'another server');
  assert.equal(databaseTrouble(new Error('x')), null);
});
