// What the dashboard shows about the daily schedule: whether the Windows task exists,
// when it checks next, and the end of the scheduler log. The demo gets a made-up answer.
import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { getLastPipelineRun } from './db.js';
import { loadSettings } from './settings.js';
import { TASK_NAME } from './schedule.js';

const LOG = join(dirname(fileURLToPath(import.meta.url)), '..', 'data', 'scheduler.log');

// Task Scheduler's own result codes. Any other value is the exit code of src/scheduled.js,
// which is 1 only when the scheduler itself failed (the reason is in data/scheduler.log).
const NOT_RUN_YET = 0x41303;
const RESULT_TEXT = new Map([
  [0, 'ok'],
  [0x41301, 'running now'],
  [NOT_RUN_YET, 'not run yet'],
  [0x41306, 'stopped by hand'],
  [0x8004131f | 0, 'skipped: the previous check was still running'],
]);

export function describeTaskResult(raw) {
  const n = Number(raw);
  if (raw == null || raw === '' || !Number.isFinite(n)) return null;
  const code = n | 0; // schtasks may print HRESULTs unsigned
  return RESULT_TEXT.get(code) ?? `failed (code ${code}); see the scheduler log`;
}

function queryTask() {
  return new Promise((resolve) => {
    if (process.platform !== 'win32') return resolve({ installed: false, note: 'the schedule uses Windows Task Scheduler' });
    execFile('schtasks', ['/Query', '/TN', TASK_NAME, '/FO', 'LIST', '/V'], { windowsHide: true, timeout: 10_000 }, (err, stdout) => {
      if (err) return resolve({ installed: false });
      const field = (name) => stdout.match(new RegExp(`^${name}:\\s*(.+)$`, 'mi'))?.[1]?.trim() ?? null;
      const result = field('Last Result');
      resolve({
        installed: true,
        state: field('Status'),
        nextCheck: field('Next Run Time'),
        // For a task that has never run, Windows reports a placeholder date in 1999.
        lastCheck: Number(result) === NOT_RUN_YET ? null : field('Last Run Time'),
        lastResult: describeTaskResult(result),
      });
    });
  });
}

/**
 * A working schedule for the demo, hourly checks and all. The real task and log describe your
 * computer: the log names its folders and the address the digest goes to.
 */
export function demoSchedule({ enabled, time, runId = 1 }, now = new Date()) {
  const stamp = (d) => d.toLocaleString('sv-SE');
  const hourly = (n) => { // the check n hours back, a second past the hour
    const d = new Date(now);
    d.setHours(d.getHours() - n, 0, 1, 0);
    return d;
  };
  const runHour = Number(String(time).split(':')[0]);
  const log = [];
  for (let n = 11; n >= 0; n--) {
    const at = hourly(n);
    const later = (minutes) => new Date(at.getTime() + minutes * 60_000);
    if (at.getHours() < runHour) log.push(`${stamp(at)}  check: waiting for ${time}`);
    else if (at.getHours() > runHour) log.push(`${stamp(at)}  check: already ran today (run ${runId}, ok)`);
    else {
      log.push(`${stamp(at)}  starting the daily run (scheduled for ${time}); output in data\\run-logs\\${stamp(at).slice(0, 10)}_${time.replace(':', '')}.log`);
      if (later(12) < now) log.push(`${stamp(later(11))}  run ${runId} finished: ok (exit code 0)`, `${stamp(later(12))}  digest sent to sam.rivera@example.com: 4 applications ready to send, 6 more matches`);
    }
  }
  return {
    taskName: TASK_NAME, enabled, time,
    task: { installed: true, state: 'Ready', nextCheck: hourly(-1).toLocaleString('en-GB'), lastCheck: hourly(0).toLocaleString('en-GB'), lastResult: 'ok' },
    log: log.slice(-12),
  };
}

export async function getScheduleStatus() {
  const settings = await loadSettings();
  if (process.env.NAVLEN_DEMO) {
    return demoSchedule({ enabled: settings['schedule.enabled'], time: settings['schedule.time'], runId: (await getLastPipelineRun())?.id });
  }
  const [task, logText] = await Promise.all([queryTask(), readFile(LOG, 'utf8').catch(() => '')]);
  return {
    taskName: TASK_NAME,
    enabled: settings['schedule.enabled'],
    time: settings['schedule.time'],
    task,
    log: logText.trim().split('\n').filter(Boolean).slice(-12),
  };
}
