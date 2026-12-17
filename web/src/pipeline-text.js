// How the dashboard describes the autopilot: the last run, Gmail checks, the next run, the
// activity feed and what the AI cost. Pure functions, so they can be tested without a page.
import { ago, companyName, eventNote, eventText, formatDay, toDateInput } from './format.js';

const done = (r) => r.status === 'ok' || r.status === 'partial';

/** Why there is no daily run: 'task', 'switch', or nothing when there is one. */
export const whyNoRun = (schedule) => (!schedule ? null : !schedule.task?.installed ? 'task' : schedule.enabled ? null : 'switch');

/** When the next daily run starts, in words. */
export function nextRunText(schedule, runs = [], now = new Date()) {
  if (!schedule) return '';
  const why = whyNoRun(schedule);
  if (why) return why === 'task' ? "not scheduled: the task isn't installed" : 'not scheduled: the daily run is off';
  const [h, m] = String(schedule.time).split(':').map(Number);
  const at = new Date(now);
  at.setHours(h, m, 0, 0);
  const today = toDateInput(now);
  // Any finished run today counts, as it does for the scheduler.
  if (runs.some((r) => done(r) && toDateInput(r.startedAt) === today)) return `tomorrow at ${schedule.time}`;
  if (now < at) return `today at ${schedule.time}`;
  return 'within the hour';
}

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const num = (n) => Number(n).toLocaleString('en-GB');

/** One run as a line: what it read, scored and wrote. */
export function runSummary(run) {
  if (!run) return '';
  const c = run.counts || {};
  const parts = [];
  if (c.fetched != null) parts.push(`${num(c.fetched)} postings read`);
  if (c.scored != null) parts.push(`${c.scored} scored in full`);
  if (c.kitsBuilt) parts.push(`${plural(c.kitsBuilt, 'application')} written`);
  const outcome = { failed: ' (failed)', partial: ' (with problems)', running: ' (still going)' }[run.status] ?? '';
  return `${parts.join(', ') || 'no counts recorded'}${outcome}`;
}

/** The last Gmail check, as a sentence. */
export function inboxText(sync, now = Date.now()) {
  if (!sync) return "Gmail hasn't been checked yet.";
  if (!sync.ok) return `The Gmail check ${ago(sync.at, now)} failed: ${sync.error || 'no reason given'}.`;
  return `Gmail was checked ${ago(sync.at, now)}${sync.moved ? `, which moved ${plural(sync.moved, 'job')}` : ''}.`;
}

/** Runs and what happened to a job, newest first: [{ key, at, title, text, note }], for a job with its jobId, company and logo. */
export function activityFeed(activity) {
  if (!activity) return [];
  const items = [
    ...(activity.runs || []).map((r) => ({
      key: `run-${r.id}`,
      at: r.startedAt,
      title: r.trigger === 'schedule' ? 'Daily run' : 'Run',
      text: runSummary(r),
      note: r.error || '',
    })),
    ...(activity.events || []).map((e) => ({
      key: `event-${e.id}`,
      at: e.at,
      jobId: e.jobId,
      company: e.company,
      logo: e.logo ?? null,
      title: companyName(e),
      text: eventText(e.type, e.notes),
      note: e.fromEmail ? eventNote(e.notes) : '',
    })),
  ];
  return items.sort((a, b) => new Date(b.at) - new Date(a.at));
}

/** The feed as days, newest first: [{ day: 'Today', items }]. */
export function feedByDay(items, now = new Date()) {
  const today = toDateInput(now);
  const yesterday = toDateInput(new Date(new Date(now).setDate(new Date(now).getDate() - 1)));
  const days = [];
  for (const item of items) {
    const date = toDateInput(item.at);
    if (days.at(-1)?.date !== date) {
      days.push({ date, day: date === today ? 'Today' : date === yesterday ? 'Yesterday' : formatDay(item.at), items: [] });
    }
    days.at(-1).items.push(item);
  }
  return days;
}

/** The headline of What Navlen did, and the sentences under it that say what the autopilot does. */
export function autopilotText({ schedule, runs = [], running = false, autopilot, lastInboxSync }, now = new Date()) {
  const next = nextRunText(schedule, runs, now);
  const off = whyNoRun(schedule);
  const title = running ? 'Reading postings now' : off ? 'Runs start when you press Run now' : next ? `The next run is ${next}` : 'Activity';
  const lines = [];
  if (off && !running) lines.push(off === 'task' ? "The daily run isn't scheduled, because its task isn't installed." : 'The daily run is switched off.');
  if (autopilot) {
    lines.push(autopilot.enabled
      ? `A run reads the new postings, scores them against your resume and writes applications for up to ${autopilot.kitsPerRun} of the best, if they score ${autopilot.minScore} or more.`
      : 'A run reads the new postings and scores them against your resume. It writes an application only when you ask.');
    lines.push(autopilot.syncInbox ? inboxText(lastInboxSync, new Date(now).getTime()) : 'The hourly Gmail check is off.');
  }
  return { title, lines };
}

const OPERATIONS = {
  flash_score: 'full scores', pro_score: 'second looks at the best', quick_score: 'first looks', tailor: 'writing applications',
  interview_prep: 'interview prep', embedding: 'comparing postings with your resume',
};

/** What the AI cost with a paid key, largest first: [{ what, cost }]. */
export function costParts(usage) {
  const byOperation = new Map();
  for (const m of usage?.byModel ?? []) byOperation.set(m.operation, (byOperation.get(m.operation) ?? 0) + Number(m.cost || 0));
  return [...byOperation].map(([op, cost]) => ({ what: OPERATIONS[op] ?? op.replace(/_/g, ' '), cost })).sort((a, b) => b.cost - a.cost);
}
