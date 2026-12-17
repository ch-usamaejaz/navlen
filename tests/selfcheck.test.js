import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checksOf } from '../src/selfcheck.js';
import { digestEmail } from '../src/digest-email.js';

const now = new Date('2026-12-17T14:00:00Z');
const ago = (days) => new Date(now - days * 86_400_000).toISOString();
const keys = (facts) => checksOf({ now, ...facts }).map((c) => c.key);
const job = (more) => ({ source: 'arbeitnow', externalId: '1', title: 'Vue Developer', postedAt: ago(1), ...more });

test('a quiet, good run has nothing to look at', () => {
  assert.deepEqual(keys({ report: [{ source: 'arbeitnow', count: 90, warnings: [] }], fetched: [job()], usual: { arbeitnow: [100, 90, 110] }, lastRunAt: ago(1), scores: Array(12).fill({ quick: 80, full: 78 }) }), []);
});

test('a source that only sends old jobs', () => {
  const found = checksOf({ now, report: [{ source: 'hackernews', count: 80 }], fetched: [job({ source: 'hackernews', postedAt: '2020-03-23' })] });
  assert.deepEqual(found, [{ key: 'stale:hackernews', strong: 'Hacker News', text: 'sends old jobs only: the newest is from 23 March 2020' }]);
});

test('a source that brings far less than usual, or whose searches fail', () => {
  const report = [{ source: 'adzuna', count: 10, warnings: Array(25).fill('HTTP 503') }];
  assert.deepEqual(keys({ report, fetched: [job({ source: 'adzuna' })], usual: { adzuna: [600, 650, 700] } }), ['few:adzuna', 'failed:adzuna']);
  assert.deepEqual(keys({ report: [{ source: 'adzuna', count: 0, error: 'HTTP 500', warnings: [] }], usual: { adzuna: [600, 650, 700] } }), [], 'the run says that itself');
});

test('a company whose developer jobs are all left out', () => {
  const openings = Array.from({ length: 6 }, (_, i) => ({ source: 'greenhouse', externalId: `quay-${i}`, title: 'Software Engineer, Trucks', description: '' }));
  const board = { ats: 'greenhouse', slug: 'quay', company: 'Quay' };
  assert.deepEqual(keys({ listings: [{ board, openings }] }), ['board:quay']);
  assert.deepEqual(keys({ listings: [{ board, openings }], fetched: [job({ source: 'greenhouse', externalId: 'quay-3' })] }), []);
});

test('pay, names and ages that cannot be right', () => {
  const added = [
    { title: 'Vue Developer', company: 'Quay', salary_min_usd: 2_600_000, salary_max_usd: 3_100_000 },
    { title: 'R&amp;D Engineer', company: 'Northlight' },
    ...Array(10).fill({ title: 'Senior Software Engineer', filter_status: 'pending', posted_at: ago(20) }),
  ];
  assert.deepEqual(keys({ added }), ['pay', 'names', 'unseen']);
  assert.match(checksOf({ now, added })[0].text, /“Vue Developer” at Quay/);
});

test('a quick score that is far above the full one, and days without a run', () => {
  assert.deepEqual(keys({ scores: Array(12).fill({ quick: 90, full: 60 }) }), ['quick']);
  assert.deepEqual(keys({ scores: Array(12).fill({ quick: 55, full: 45 }) }), ['low']);
  assert.deepEqual(keys({ scores: [{ quick: 90, full: 20 }] }), [], 'one says little');
  assert.deepEqual(keys({ lastRunAt: ago(4) }), ['gap']);
});

test('the digest names them', () => {
  const run = { runDate: '2026-12-17', status: 'ok', counts: { fetched: 10 }, warnings: [], checks: [{ key: 'gap', strong: 'There was no run', text: 'for 4 days' }] };
  const { text, html } = digestEmail({ run, kits: [], jobs: [], followUps: [], waiting: 0, spend: null, matchScore: 75, base: 'http://localhost' }, now);
  assert.match(text, /Needs a look:\n- There was no run for 4 days\./);
  assert.match(html, /There was no run for 4 days\./);
});
