// When the daily run is due. Pure so it can be tested; src/scheduled.js acts on it.

export const TASK_NAME = 'Navlen';
export const MAX_ATTEMPTS_PER_DAY = 3;
// A run still marked "running" after this long died without recording its result.
export const RUN_PRESUMED_DEAD_SECONDS = 2 * 60 * 60;

/**
 * runsToday: today's pipeline_runs rows ({ id, status, ageSeconds }), any trigger.
 * Returns { due, reason }. One successful run a day is enough, whoever started it; a
 * failed run is retried at the next hourly check, up to MAX_ATTEMPTS_PER_DAY.
 */
export function isRunDue({ now = new Date(), enabled, time, runsToday }) {
  if (!enabled) return { due: false, reason: 'the schedule is turned off in Settings' };
  const [h, m] = String(time).split(':').map(Number);
  const at = new Date(now);
  at.setHours(h, m, 0, 0);
  if (now < at) return { due: false, reason: `waiting for ${time}` };

  const alive = (r) => r.status === 'running' && r.ageSeconds < RUN_PRESUMED_DEAD_SECONDS;
  const running = runsToday.find(alive);
  if (running) return { due: false, reason: `run ${running.id} is still going` };
  const done = runsToday.find((r) => r.status === 'ok' || r.status === 'partial');
  if (done) return { due: false, reason: `already ran today (run ${done.id}, ${done.status})` };

  const failed = runsToday.filter((r) => r.status === 'failed' || (r.status === 'running' && !alive(r))).length;
  if (failed >= MAX_ATTEMPTS_PER_DAY) return { due: false, reason: `gave up after ${failed} failed attempts today` };
  return {
    due: true,
    reason: failed ? `retrying after ${failed} failed attempt(s)` : `scheduled for ${time}`,
  };
}

/** How many of the latest lines in the scheduler's log say this, one after the other. */
export function timesInARow(logText, text) {
  const lines = logText.split('\n').filter((l) => /^\d{4}-\d{2}-\d{2} /.test(l)); // the rest are parts of a longer message
  const last = lines.findLastIndex((l) => !l.includes(text));
  return lines.length - 1 - last;
}
