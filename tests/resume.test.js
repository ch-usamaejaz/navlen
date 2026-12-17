import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseEnv } from 'node:util';
import { quoted, saveEnv, withValues } from '../src/env-file.js';
import { saveGeminiKey } from '../src/gemini-key.js';
import { databaseTrouble, login } from '../src/mysql.js';
import { profileFromResume } from '../src/candidate.js';
import { cleanResume, isExample, missingIn, readResume, saveResume } from '../src/resume.js';

const example = JSON.parse(readFileSync(new URL('../resume.example.json', import.meta.url), 'utf8'));
const mine = { ...example, name: 'Ana Lima', email: 'ana@example.com' };

/** Run with other environment variables, and put the real ones back. */
async function withEnv(values, fn) {
  const before = Object.fromEntries(Object.keys(values).map((k) => [k, process.env[k]]));
  const set = (all) => { for (const [k, v] of Object.entries(all)) if (v === undefined) delete process.env[k]; else process.env[k] = v; };
  set(values);
  try { return await fn(); } finally { set(before); }
}
async function inFolder(fn) {
  const dir = await mkdtemp(join(tmpdir(), 'navlen-'));
  try { return await fn(dir); } finally { await rm(dir, { recursive: true, force: true }); }
}

test('a saved resume: tidied, with what else the file says, and the old one beside it', () => inFolder(async (dir) => {
  const file = join(dir, 'resume.json');
  await withEnv({ RESUME_FILE: file, NAVLEN_DEMO: undefined }, async () => {
    assert.deepEqual(await readResume(), { resume: null, file: 'resume.json', changedAt: null });
    await saveResume({ ...mine, linkedin: 'https://www.linkedin.com/in/ana/', preferences: undefined });
    assert.equal((await readResume()).resume.linkedin, 'linkedin.com/in/ana');
    assert.deepEqual(await readdir(dir), ['resume.json'], 'nothing to keep the first time');

    await writeFile(file, JSON.stringify({ ...mine, preferences: { noticePeriod: 'a month' } }));
    await saveResume({ ...mine, name: 'Ana  Lima ', preferences: undefined });
    const { resume } = await readResume();
    assert.equal(resume.name, 'Ana Lima');
    assert.deepEqual(resume.preferences, { noticePeriod: 'a month' }, 'what you want is not in the form, and stays');
    const before = (await readdir(dir)).find((f) => f.includes('before'));
    assert.match(before, /^resume\.before-\d{4}-\d\d-\d\d\.json$/);
    await saveResume({ ...mine, name: 'Somebody Else' });
    assert.equal(JSON.parse(await readFile(join(dir, before), 'utf8')).name, 'Ana Lima', 'it keeps the file as the day found it');
    assert.equal((await readdir(dir)).length, 2);
  });
}));

test('a resume that misses something is not saved, and says what', () => inFolder(async (dir) => {
  await withEnv({ RESUME_FILE: join(dir, 'resume.json'), NAVLEN_DEMO: undefined }, async () => {
    await assert.rejects(saveResume({ ...mine, email: 'ana', summary: ' ' }), /still needs your email address and a summary\.$/);
    await assert.rejects(saveResume(null), /not a resume/);
    await assert.rejects(saveResume({ ...mine, experience: [{ title: 'Engineer', from: '2020', highlights: ['x'] }] }), /an employer for Engineer\./);
    assert.deepEqual(await readdir(dir), []);
  });
  await withEnv({ RESUME_FILE: join(dir, 'resume.json'), NAVLEN_DEMO: '1' }, () => assert.rejects(saveResume(mine), /The demo keeps/));
}));

test('missingIn and cleanResume', () => {
  assert.deepEqual(missingIn(example), []);
  assert.deepEqual(missingIn({}), ['your name', 'your email address', 'a summary', 'your skills', 'at least one job']);
  const clean = cleanResume({ name: { a: 1 }, yearsOfExperience: 'nine', skills: { Tools: ['Git', 'Git', '', 5], Empty: [] }, experience: [{}, { title: 'Engineer', team: 'Core', highlights: 'no list' }], education: 'x' });
  assert.deepEqual([clean.name, clean.yearsOfExperience, clean.skills, clean.education], ['', 0, { Tools: ['Git', '5'] }, []]);
  assert.deepEqual(clean.experience, [{ title: 'Engineer', company: '', from: '', to: '', keywords: [], highlights: [], team: 'Core' }]);
  assert.deepEqual(cleanResume({ skills: { B: ['x'], A: ['y'] } }, { skillOrder: ['A'] }).skillOrder, ['B', 'A']);
  assert.throws(() => cleanResume([]), /not a resume/);
});

test('the example counts as nobody\'s resume, except in the demo', async () => {
  await withEnv({ NAVLEN_DEMO: undefined }, () => assert.equal(isExample(example), true));
  await withEnv({ NAVLEN_DEMO: '1' }, () => assert.equal(isExample(example), false));
  assert.equal(isExample(mine), false);
});

test('the profile takes its level and stack from the resume', () => {
  const p = (r) => profileFromResume({ location: 'Porto, Portugal', ...r });
  assert.deepEqual(p({ skills: { languages: ['Java', 'Kotlin', 'SQL'], tools: ['Spring Boot', 'Docker'] } }).coreStack, ['Java', 'Kotlin', 'Spring Boot']);
  assert.ok(p({ skills: { languages: ['Excel'] } }).coreStack.includes('JavaScript'), 'as shipped when it names none');
  const level = (title, yearsOfExperience) => p({ experience: [{ title }], yearsOfExperience }).seniority;
  assert.deepEqual([level('Software Engineer', 9), level('Software Engineer', 3), level('Developer', 1), level('Junior Developer', 2), level('Senior Developer', 4), p({}).seniority], ['Senior', 'Mid-level', 'Junior', 'Junior', 'Senior', 'Senior']);
});

// --- .env -----------------------------------------------------------------------------------------------------------

test('a value put in .env comes back as it was, and the rest stays', () => {
  const env = '# a comment\r\nMYSQL_USER=root\r\nMYSQL_PASSWORD=\r\n\r\nOTHER="a b"\r\n';
  for (const value of ['simple', 'with space', 'h#sh', 'quote"s', "single's", 'back\\slash\\n', '$HOME', ' edge ', 'a=b', '']) {
    const text = withValues(env, { MYSQL_PASSWORD: value, GEMINI_API_KEY_FREE_TIER: 'new' });
    const back = parseEnv(text);
    assert.deepEqual([back.MYSQL_PASSWORD, back.MYSQL_USER, back.OTHER, back.GEMINI_API_KEY_FREE_TIER], [value, 'root', 'a b', 'new'], value);
    assert.ok(text.startsWith('# a comment\r\n') && text.endsWith('\r\n'));
  }
  assert.throws(() => quoted('two\nlines'));
  assert.throws(() => quoted('all "three\' `kinds'));
});

test('a Gemini key is tried first, and only a good one is kept', () => inFolder(async (dir) => {
  const KEY = 'a-made-up-key-for-this-test-only-123';
  const kept = [];
  const save = async (values) => { kept.push(values); };
  const answers = (status) => async (url, init) => { assert.equal(init.headers['x-goog-api-key'], KEY); assert.ok(!url.includes(KEY), 'never in an address'); return { status, ok: status === 200 }; };
  await withEnv({ NAVLEN_DEMO: undefined }, async () => {
    await assert.rejects(saveGeminiKey('two words', { save }), /doesn't look like a Gemini key/);
    await assert.rejects(saveGeminiKey(KEY, { save, ask: answers(400) }), /doesn't accept this key/);
    await assert.rejects(saveGeminiKey(KEY, { save, ask: answers(503) }), /error \(503\)/);
    await assert.rejects(saveGeminiKey(KEY, { save, ask: async () => { throw new Error('offline'); } }), /doesn't answer/);
    assert.deepEqual(kept, []);
    await saveGeminiKey(` ${KEY}\n`, { save, ask: answers(200) });
    await saveGeminiKey(KEY, { save, ask: answers(429) });
    assert.deepEqual(kept, [{ GEMINI_API_KEY_FREE_TIER: KEY }, { GEMINI_API_KEY_FREE_TIER: KEY }]);
  });
  await withEnv({ NAVLEN_DEMO: '1' }, () => assert.rejects(saveGeminiKey(KEY, { save }), /demo works without/));
  // And where it's kept, it counts at once.
  const path = join(dir, '.env');
  await writeFile(path, 'GEMINI_API_KEY_FREE_TIER=\n');
  await withEnv({ GEMINI_API_KEY_FREE_TIER: undefined }, async () => {
    await saveEnv({ GEMINI_API_KEY_FREE_TIER: KEY }, path);
    assert.equal(process.env.GEMINI_API_KEY_FREE_TIER, KEY);
  });
  assert.equal(await readFile(path, 'utf8'), `GEMINI_API_KEY_FREE_TIER=${KEY}\n`);
}));

// --- MySQL ------------------------------------------------------------------------------------------------------------

test("a MySQL near by may send its key, so a login works after it restarts; one far away may not", () => {
  const key = (MYSQL_HOST) => login({ MYSQL_HOST }).allowPublicKeyRetrieval ?? false;
  for (const host of [undefined, 'localhost', '127.0.0.1', '::1', 'mysql']) assert.equal(key(host), true, host);
  for (const host of ['db.example.com', '10.0.0.5', '2001:db8::1']) assert.equal(key(host), false, host);
  assert.equal(login({}).port, 3306);
});

test('databaseTrouble names what to do, whether or not the driver calls it fatal', () => {
  const env = { MYSQL_HOST: 'localhost', MYSQL_PORT: '3306', MYSQL_USER: 'ana', MYSQL_DATABASE: 'navlen' };
  assert.match(databaseTrouble({ code: 'ER_ACCESS_DENIED_ERROR' }, env), /user and password in \.env/);
  assert.match(databaseTrouble({ code: 'ER_DBACCESS_DENIED_ERROR' }, env), /doesn't let the user "ana" use the database "navlen"/);
  assert.match(databaseTrouble({ code: 'PUBLIC_KEY_RETRIEVAL_NOT_ALLOWED', fatal: true }, env), /another computer/);
  assert.equal(databaseTrouble({ code: 'ER_DUP_ENTRY' }, env), null);
});
