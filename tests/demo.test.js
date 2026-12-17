import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { demoSchedule } from '../src/schedule-status.js';

test('RESUME_FILE replaces every resume file, so the demo never shows yours', async () => {
  const file = join(mkdtempSync(join(tmpdir(), 'resume-file-')), 'resume.json');
  writeFileSync(file, JSON.stringify({ name: 'Sam Rivera', email: 'sam.rivera@example.com', experience: [] }));
  const before = process.env.RESUME_FILE;
  process.env.RESUME_FILE = file;
  try {
    // A fresh copy of the module, with nothing cached from the real resume.
    const { loadResume } = await import('../src/profiles.js?resume-file-test');
    assert.equal((await loadResume()).name, 'Sam Rivera');
    assert.equal((await loadResume('fullstack')).name, 'Sam Rivera', 'the per-role resumes too');
  } finally {
    if (before === undefined) delete process.env.RESUME_FILE;
    else process.env.RESUME_FILE = before;
  }
});

test('an edited resume counts at once, also for the stand-ins Google gets', async () => {
  const file = join(mkdtempSync(join(tmpdir(), 'resume-edit-')), 'resume.json');
  const write = (name, minute) => {
    writeFileSync(file, JSON.stringify({ name, email: 'someone@example.com', experience: [] }));
    utimesSync(file, new Date(2026, 11, 10, 9, minute), new Date(2026, 11, 10, 9, minute));
  };
  const before = process.env.RESUME_FILE;
  process.env.RESUME_FILE = file;
  try {
    const { loadResume } = await import('../src/profiles.js');
    const { resumeMask } = await import('../src/mask.js');
    write('Sam Rivera', 1);
    assert.equal((await loadResume()).name, 'Sam Rivera');
    assert.equal(await loadResume(), await loadResume(), 'read once while it stays the same');
    assert.equal((await resumeMask()).hide('Sam Rivera and Ada Quill'), 'CANDIDATE_NAME and Ada Quill');
    write('Ada Quill', 2);
    assert.equal((await loadResume()).name, 'Ada Quill');
    assert.equal((await resumeMask()).hide('Sam Rivera and Ada Quill'), 'Sam Rivera and CANDIDATE_NAME');
    writeFileSync(file, '{ "name": ');
    await assert.rejects(loadResume(), /^Error: resume\.json isn't valid JSON/);
  } finally {
    if (before === undefined) delete process.env.RESUME_FILE;
    else process.env.RESUME_FILE = before;
  }
});

test("the demo's schedule is made up: a working one, with nothing from this computer", () => {
  const s = demoSchedule({ enabled: true, time: '09:00', runId: 14 }, new Date(2026, 11, 10, 11, 20));
  assert.equal(s.time, '09:00');
  assert.equal(s.task.installed, true);
  assert.equal(s.task.lastResult, 'ok');
  const log = s.log.join('\n');
  assert.match(log, /2026-12-10 08:00:01 {2}check: waiting for 09:00/);
  assert.match(log, /2026-12-10 09:00:01 {2}starting the daily run/);
  assert.match(log, /2026-12-10 09:11:01 {2}run 14 finished: ok/);
  assert.match(log, /2026-12-10 11:00:01 {2}check: already ran today \(run 14, ok\)$/);
  assert.doesNotMatch(log, /[A-Z]:\\|\/Users\/|\/home\//, 'a folder of this computer');
  assert.deepEqual(log.match(/[\w.]+@[\w.]+(?=:)/g), ['sam.rivera@example.com']);
});

test('before the run of the day the demo only waits', () => {
  const s = demoSchedule({ enabled: true, time: '09:00' }, new Date(2026, 11, 10, 8, 30));
  assert.match(s.log.at(-1), /check: waiting for 09:00$/);
});
