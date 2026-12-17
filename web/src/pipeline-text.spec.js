import { describe, expect, test } from 'vitest';
import { activityFeed, autopilotText, costParts, feedByDay, inboxText, nextRunText, runSummary } from './pipeline-text.js';

const schedule = { enabled: true, time: '09:00', task: { installed: true } };
const at = (day, hour, minute = 0) => new Date(2026, 11, day, hour, minute);

describe('the next run', () => {
  const morning = at(9, 8);
  const evening = at(9, 20);

  test('when it starts', () => {
    expect(nextRunText(null)).toBe('');
    expect(nextRunText(schedule, [], morning)).toBe('today at 09:00');
    expect(nextRunText(schedule, [], evening)).toBe('within the hour');
    expect(nextRunText(schedule, [{ status: 'ok', startedAt: at(9, 9, 1) }], evening)).toBe('tomorrow at 09:00');
    expect(nextRunText(schedule, [{ status: 'failed', startedAt: at(9, 9, 1) }], evening)).toBe('within the hour');
  });

  test('why there is none', () => {
    expect(nextRunText({ ...schedule, task: { installed: false } }, [], morning)).toBe("not scheduled: the task isn't installed");
    expect(nextRunText({ ...schedule, enabled: false }, [], morning)).toBe('not scheduled: the daily run is off');
  });

  test('what the log says first', () => {
    const autopilot = { enabled: true, minScore: 75, kitsPerRun: 5, syncInbox: true };
    const page = autopilotText({ schedule, autopilot, lastInboxSync: { ok: true, at: at(9, 7, 30), moved: 1 } }, morning);
    expect(page.title).toBe('The next run is today at 09:00');
    expect(page.lines).toEqual([
      'A run reads the new postings, scores them against your resume and writes applications for up to 5 of the best, if they score 75 or more.',
      'Gmail was checked 30m ago, which moved 1 job.',
    ]);
    const off = autopilotText({ schedule: { ...schedule, enabled: false }, autopilot: { ...autopilot, enabled: false, syncInbox: false } }, morning);
    expect(off.title.replace(/\u00a0/g, ' ')).toBe('Runs start when you press Run now');
    expect(off.lines).toEqual([
      'The daily run is switched off.',
      'A run reads the new postings and scores them against your resume. It writes an application only when you ask.',
      'The hourly Gmail check is off.',
    ]);
    const missing = autopilotText({ schedule: { ...schedule, task: { installed: false } } }, morning);
    expect(missing.lines).toEqual(["The daily run isn't scheduled, because its task isn't installed."]);
    expect(autopilotText({ schedule, running: true }, morning).title).toBe('Reading postings now');
  });
});

test('a run in a line', () => {
  expect(runSummary({ status: 'ok', counts: { fetched: 3412, scored: 30, kitsBuilt: 1 } })).toBe('3,412 postings read, 30 scored in full, 1 application written');
  expect(runSummary({ status: 'partial', counts: { fetched: 90, scored: 3, kitsBuilt: 5 } })).toBe('90 postings read, 3 scored in full, 5 applications written (with problems)');
  expect(runSummary({ status: 'ok', counts: { fetched: 90, scored: 3, kitsBuilt: 0 } })).toBe('90 postings read, 3 scored in full');
  expect(runSummary({ status: 'failed', counts: {} })).toBe('no counts recorded (failed)');
  expect(runSummary(null)).toBe('');
});

test('a Gmail check in a sentence', () => {
  const now = at(9, 12).getTime();
  const fiveAgo = new Date(now - 5 * 60_000);
  expect(inboxText(null, now)).toBe("Gmail hasn't been checked yet.");
  expect(inboxText({ ok: true, at: fiveAgo, moved: 0 }, now)).toBe('Gmail was checked 5m ago.');
  expect(inboxText({ ok: true, at: fiveAgo, moved: 2 }, now)).toBe('Gmail was checked 5m ago, which moved 2 jobs.');
  expect(inboxText({ ok: false, at: fiveAgo, error: 'bad login' }, now)).toBe('The Gmail check 5m ago failed: bad login.');
});

describe('the activity feed', () => {
  const activity = {
    runs: [{ id: 1, trigger: 'schedule', status: 'ok', startedAt: at(9, 9), counts: { fetched: 10, scored: 2, kitsBuilt: 1 } }],
    events: [
      { id: 7, jobId: 42, type: 'kit:auto', at: at(9, 9, 5), notes: 'Kit built automatically (score 90)', title: 'Engineer', company: 'Acme', logo: '/api/logos/acme' },
      { id: 8, jobId: 43, type: 'rejection', at: at(8, 10), notes: 'Your application', fromEmail: true, title: 'Developer', company: null },
      { id: 9, jobId: 44, type: 'status:interviewing', at: at(6, 10), notes: 'auto-set from inbox sync', fromEmail: true, title: 'Engineer', company: 'Bolt' },
    ],
  };

  test('newest first: the runs, and what happened to a job', () => {
    const feed = activityFeed(activity);
    expect(feed.map((f) => f.key)).toEqual(['event-7', 'run-1', 'event-8', 'event-9']);
    expect(feed[0]).toMatchObject({ title: 'Acme', text: 'Application written', note: '', jobId: 42, logo: '/api/logos/acme' });
    expect(feed[1]).toMatchObject({ title: 'Daily run', text: '10 postings read, 2 scored in full, 1 application written' });
    expect(feed[1].jobId).toBeUndefined();
    expect(feed[2]).toMatchObject({ title: 'Unknown company', text: 'An email says no', note: 'Your application' });
    expect(feed[3]).toMatchObject({ text: 'Moved to Interviewing after their email', note: '' });
    expect(activityFeed(null)).toEqual([]);
  });

  test('by day', () => {
    const days = feedByDay(activityFeed(activity), at(9, 20));
    expect(days.map((d) => d.items.length)).toEqual([2, 1, 1]);
    expect(days.slice(0, 2).map((d) => d.day)).toEqual(['Today', 'Yesterday']);
    expect(days[2].day).toMatch(/^Sun,? 6 Dec$/);
  });
});

test('what the AI cost, by what it did, the largest first', () => {
  const usage = {
    byModel: [
      { model: 'flash', operation: 'tailor', cost: 0.1 }, { model: 'flash', operation: 'flash_score', cost: 0.4 },
      { model: 'pro', operation: 'flash_score', cost: '0.5' }, { model: 'x', operation: 'odd_job', cost: 0.2 },
    ],
  };
  expect(costParts(usage)).toEqual([
    { what: 'full scores', cost: 0.9 }, { what: 'odd job', cost: 0.2 }, { what: 'writing applications', cost: 0.1 },
  ]);
  expect(costParts(null)).toEqual([]);
});
