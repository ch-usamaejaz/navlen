// Autopilot picks and the map's districts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { choosePicks } from '../src/autopilot.js';
import { isRemoteJob, pipelineColumn, PIPELINE_COLUMNS } from '../src/cards.js';
import { validateSetting } from '../src/settings.js';

const job = (id, company, status = 'new', score = 80) => ({ id, company, status, score, title: `Job ${id}` });

test('choosePicks: best first, one per company, up to the limit', () => {
  const picks = choosePicks([
    job(1, 'Acme', 'new', 92),
    job(2, ' ACME ', 'new', 90), // same company once normalized
    job(3, 'Globex', 'new', 85),
    job(4, 'Initech', 'new', 80),
    job(5, 'Umbrella', 'new', 78),
  ], 3);
  assert.deepEqual(picks.map((p) => p.id), [1, 3, 4]);
});

test('choosePicks: jobs you marked interested are never skipped for their company', () => {
  const picks = choosePicks([
    job(1, 'Acme', 'interested', 70),
    job(2, 'Acme', 'interested', 65),
    job(3, 'Acme', 'new', 95),
    job(4, 'Globex', 'new', 90),
  ], 5);
  assert.deepEqual(picks.map((p) => p.id), [1, 2, 4]);
});

test('choosePicks: jobs without a company are told apart by id', () => {
  const picks = choosePicks([job(1, null), job(2, ''), job(3, null)], 5);
  assert.deepEqual(picks.map((p) => p.id), [1, 2, 3]);
});

test('choosePicks: a limit of 0 picks nothing', () => {
  assert.deepEqual(choosePicks([job(1, 'Acme')], 0), []);
});

test('isRemoteJob: by what the posting says or by where the job is', () => {
  for (const [location, workMode] of [['Berlin, Germany', 'remote'], ['Remote (EU)', null], ['Cape Town (Remote)', 'unknown'], ['Worldwide', null], ['Anywhere in Europe', 'unknown']]) {
    assert.equal(isRemoteJob(location, workMode), true, `${location}, ${workMode}`);
  }
  for (const [location, workMode] of [['Berlin, Germany', 'hybrid'], ['Oslo', 'onsite'], ['Toronto', null], [null, null], ['', 'unknown']]) {
    assert.equal(isRemoteJob(location, workMode), false, `${location}, ${workMode}`);
  }
});

test('pipelineColumn: kit or not decides Found vs Ready; statuses map to their columns', () => {
  assert.equal(pipelineColumn('new', false), 'found');
  assert.equal(pipelineColumn('interested', false), 'found');
  assert.equal(pipelineColumn('new', true), 'ready');
  assert.equal(pipelineColumn('interested', true), 'ready');
  assert.equal(pipelineColumn('applied', true), 'applied');
  assert.equal(pipelineColumn('interviewing', false), 'interviewing');
  assert.equal(pipelineColumn('offer', false), 'offer');
  assert.equal(pipelineColumn('rejected_by_employer', true), 'closed');
  assert.equal(pipelineColumn('no_answer', true), 'closed');
  assert.equal(pipelineColumn('skipped', true), null);
  // Every column a status can land in is on the map.
  const keys = new Set(PIPELINE_COLUMNS.map((c) => c.key));
  for (const s of ['new', 'applied', 'interviewing', 'offer', 'rejected_by_employer']) {
    assert.ok(keys.has(pipelineColumn(s, false)), s);
  }
});

test('autopilot settings: validated like the others', () => {
  assert.equal(validateSetting('autopilot.enabled', false), false);
  assert.equal(validateSetting('autopilot.minScore', 80), 80);
  assert.throws(() => validateSetting('autopilot.minScore', 120));
  assert.throws(() => validateSetting('autopilot.kitsPerRun', 50));
});
