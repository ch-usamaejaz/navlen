// Started every hour by the "Navlen" Windows scheduled task (npm run schedule:install).
// Runs the pipeline once the time set in Settings has passed and today's run hasn't
// happened yet, then emails the digest. Progress goes to data/scheduler.log; each run's
// full output to data/run-logs/.
import { spawn } from 'node:child_process';
import { createWriteStream } from 'node:fs';
import { appendFile, mkdir, readFile, readdir, rename, stat, unlink } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { loadSettings } from './settings.js';
import { getPipelineRunsOn, addRunWarning, closeDb, databaseTrouble, recordInboxSync, lastInboxSyncOk } from './db.js';
import { gmailReady } from './gmail.js';
import { daysToRead, syncInbox } from './inbox.js';
import { isRunDue, timesInARow } from './schedule.js';
import { sendDigest, sendNote } from './digest.js';
import { localDateStr } from './dates.js';
import { waitingJobIds } from './cards.js';
import { checkPages, judgeJobs } from './postings.js';
import { skipClosed } from './tracker.js';
import { readsLinkedInPages } from './sources/index.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dataDir = join(root, 'data');
export const SCHEDULER_LOG = join(dataDir, 'scheduler.log');
export const RUN_LOG_DIR = join(dataDir, 'run-logs');
const MAX_LOG_BYTES = 512 * 1024;
const KEEP_RUN_LOGS = 30;
/** How many postings an hour are opened to see whether they are still there. LinkedIn refuses more at once. */
const PAGES_PER_HOUR = 8;
/** After so many checks in a row without the database, you get an email. Once, and again only after it worked in between. */
const TELL_AFTER = 3;

async function log(line) {
  const stamp = new Date().toLocaleString('sv-SE'); // 2026-12-09 09:00:00, local time
  await mkdir(dataDir, { recursive: true });
  const size = await stat(SCHEDULER_LOG).then((s) => s.size, () => 0);
  if (size > MAX_LOG_BYTES) await rename(SCHEDULER_LOG, `${SCHEDULER_LOG}.old`).catch(() => {});
  await appendFile(SCHEDULER_LOG, `${stamp}  ${line}\n`);
}

async function pruneRunLogs() {
  const files = (await readdir(RUN_LOG_DIR)).filter((f) => f.endsWith('.log')).sort();
  for (const f of files.slice(0, Math.max(0, files.length - KEEP_RUN_LOGS))) {
    await unlink(join(RUN_LOG_DIR, f)).catch(() => {});
  }
}

function runPipeline(logPath) {
  return new Promise((resolve) => {
    const out = createWriteStream(logPath);
    const child = spawn(process.execPath, ['--env-file=.env', join(root, 'src', 'apply.js')], {
      cwd: root,
      env: { ...process.env, NAVLEN_TRIGGER: 'schedule' },
      windowsHide: true,
    });
    child.stdout.pipe(out, { end: false });
    child.stderr.pipe(out, { end: false });
    child.on('error', (err) => {
      out.end(`\ncould not start the run: ${err.message}\n`);
      resolve(-1);
    });
    child.on('exit', (code) => {
      out.end();
      resolve(code);
    });
  });
}

async function main() {
  const settings = await loadSettings({ fresh: true });
  const today = localDateStr();
  const runsToday = await getPipelineRunsOn(today);
  const { due, reason } = isRunDue({
    enabled: settings['schedule.enabled'],
    time: settings['schedule.time'],
    runsToday,
  });
  if (!due) {
    await log(`check: ${reason}`);
    await checkInbox(settings, 2);
    await checkPostings(settings);
    return;
  }

  await mkdir(RUN_LOG_DIR, { recursive: true });
  const runLog = join(RUN_LOG_DIR, `${today}_${new Date().toTimeString().slice(0, 5).replace(':', '')}.log`);
  await log(`starting the daily run (${reason}); output in ${runLog}`);
  const before = Math.max(0, ...runsToday.map((r) => r.id));
  const code = await runPipeline(runLog);
  await pruneRunLogs();

  const run = (await getPipelineRunsOn(today)).find((r) => r.id > before && r.trigger === 'schedule');
  if (!run) {
    await log(`the run exited (code ${code}) without recording a run; see ${runLog}`);
    return;
  }
  await log(`run ${run.id} finished: ${run.status} (exit code ${code})`);
  // Before the digest, so it reflects replies that arrived overnight.
  await checkInbox(settings, 3);
  try {
    const result = await sendDigest(run.id);
    await log(result.sent ? `digest sent to ${result.to}: ${result.subject}` : `digest not sent: ${result.reason}`);
  } catch (e) {
    await log(`digest failed: ${e.message}`);
    await addRunWarning(run.id, `the digest email could not be sent: ${e.message}`).catch(() => {});
  }
}

/**
 * Check Gmail for replies, so the jobs move on their own. Runs on every hourly check; only the last few
 * days are read (each message is downloaded), and seen messages are skipped. After a break, when the
 * computer or MySQL was off, it goes back to the last check that worked.
 */
async function checkInbox(settings, least) {
  if (!settings['autopilot.syncInbox'] || !gmailReady()) return;
  try {
    const r = await syncInbox({ daysBack: daysToRead(await lastInboxSyncOk(), { least }) });
    await recordInboxSync('schedule', r).catch(() => {});
    if (!r.ok) {
      await log(`gmail: ${r.message || r.error}`);
      return;
    }
    const moved = r.updates.filter((u) => u.promoted && !u.eventDeduped);
    if (moved.length) {
      await log(`gmail: moved ${moved.map((u) => `${u.company || 'a job'} to ${u.newStatus}`).join(', ')}`);
    }
  } catch (e) {
    await recordInboxSync('schedule', { ok: false, message: e.message }).catch(() => {});
    await log(`gmail check failed: ${e.message}`);
  }
}

/** See whether some of the jobs that wait for you are closed by now. The run does most of it; this goes on where it had to stop. */
async function checkPostings(settings) {
  try {
    const { asked, gone } = await checkPages(await waitingJobIds(settings), { readsLinkedIn: await readsLinkedInPages(), limit: PAGES_PER_HOUR });
    if (asked) await judgeJobs();
    if (gone) await log(`postings: ${gone} of ${asked} closed`);
    const { skipped, back } = await skipClosed();
    if (skipped.length) await log(`skipped, because they closed: ${skipped.join(', ')}`);
    if (back.length) await log(`open again: ${back.join(', ')}`);
  } catch (e) {
    await log(`checking postings failed: ${e.message}`);
  }
}

/** Without MySQL nothing runs, and the dashboard can't say so either. */
async function noDatabase(trouble) {
  await log(`nothing done: ${trouble}`);
  if (timesInARow(await readFile(SCHEDULER_LOG, 'utf8'), 'nothing done: ') !== TELL_AFTER || !gmailReady()) return;
  await sendNote({
    subject: "Navlen can't look for jobs: MySQL isn't running",
    text: `${trouble}\n\nNavlen has tried ${TELL_AFTER} times, an hour apart. Until MySQL runs, it can't look for new jobs, read your replies or remind you of anything. Start MySQL (or Docker, if it runs there), and the next check goes on by itself.`,
  });
  await log('nothing done: emailed you about it');
}

main()
  .catch(async (e) => {
    process.exitCode = 1;
    const trouble = databaseTrouble(e);
    if (trouble) return noDatabase(trouble);
    await log(`scheduler error: ${e.stack || e.message}`).catch(() => {});
  })
  .catch((e) => log(`the email about it failed: ${e.message}`).catch(() => {}))
  .finally(() => closeDb());
