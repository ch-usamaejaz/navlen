// After every run Navlen looks at what it brought and asks whether that can be right. A source can answer without
// an error and still send jobs from years ago; a score can be given and still be far off. Such things make no
// noise, so this file looks for them. No AI: it counts and compares. What it finds is stored with the run
// (pipeline_runs.checks) and shows in the dashboard under "Needs a look", in the run's log and in the digest.
import { getDb } from './db.js';
import { classifyRole } from './relevance.js';

const DAY = 86_400_000;
const NAMES = {
  greenhouse: 'Greenhouse', lever: 'Lever', ashby: 'Ashby', adzuna: 'Adzuna', jooble: 'Jooble', ycombinator: 'Y Combinator', remotive: 'Remotive', remoteok: 'Remote OK',
  weworkremotely: 'We Work Remotely', arbeitnow: 'Arbeitnow', himalayas: 'Himalayas', hackernews: 'Hacker News', linkedin_alerts: 'LinkedIn alerts', linkedin: 'LinkedIn', indeed_alerts: 'Indeed alerts',
};
const nameOf = (source) => NAMES[source] ?? source;
const day = (at) => new Date(at).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
const median = (list) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)];
const average = (list) => list.reduce((a, b) => a + b, 0) / list.length;
const some = (jobs) => `${jobs.slice(0, 2).map((j) => `“${String(j.title).slice(0, 60)}”${j.company ? ` at ${j.company}` : ''}`).join(' and ')}${jobs.length > 2 ? ` and ${jobs.length - 2} more` : ''}`;

/** A source whose newest job is this old sends the wrong list. */
const STALE_DAYS = 30;
/** So many failed searches of one source are more than a hiccup. */
const MANY_FAILED = 5;
/** Titles that are a developer's job whatever the filters say: what this file holds the filters against. */
const DEV_TITLE = /\b(?:software|web|front[-\s]?end|back[-\s]?end|full[-\s]?stack)\s+(?:engineer|developer)\b/i;
/** What a name has in it when its text was read wrong: "R&amp;D", "Zürich" saved as "ZÃ¼rich". */
const BROKEN_NAME = /&(?:[a-z]+|#\d+);|<\/?[a-z][^>]*>|Ã[\u0080-\u00bf]|â€/i;

/**
 * What looks wrong about a run: [{ key, strong, text }], each said as "strong text".
 *   report   [{ source, count, error, idle, warnings }], fetched the jobs, listings the company boards (fetchAllSources)
 *   usual    source → the number of jobs it brought on earlier runs
 *   added    the jobs that are new: rows of the jobs table
 *   scores   [{ quick, full }] of the jobs scored in full
 *   lastRunAt when the run before this one ended
 */
export function checksOf({ report = [], fetched = [], listings = [], usual = {}, added = [], scores = [], lastRunAt = null, now = new Date() }) {
  const out = [];
  const add = (key, strong, text) => out.push({ key, strong, text });

  const newest = {};
  for (const j of fetched) {
    const at = Date.parse(j.postedAt ?? j.upSince ?? '');
    if (at && at <= now.getTime() + DAY) newest[j.source] = Math.max(newest[j.source] ?? 0, at);
  }
  for (const { source, count, error, idle, warnings = [] } of report) {
    if (error || idle) continue; // the run says so itself
    if (newest[source] && now - newest[source] > STALE_DAYS * DAY) add(`stale:${source}`, nameOf(source), `sends old jobs only: the newest is from ${day(newest[source])}`);
    const before = usual[source] ?? [];
    if (before.length >= 3 && median(before) >= 20 && count < median(before) / 4) add(`few:${source}`, nameOf(source), `brought ${count} jobs, and usually about ${median(before)}`);
    if (warnings.length >= MANY_FAILED) add(`failed:${source}`, nameOf(source), `didn't answer ${warnings.length} searches, so some of its jobs are missing`);
  }

  const kept = new Set(fetched.map((j) => `${j.source} ${j.externalId}`));
  for (const { board, openings } of listings) {
    const theirs = openings.filter((o) => DEV_TITLE.test(o.title));
    if (theirs.length < 5 || theirs.some((o) => kept.has(`${o.source ?? board.ats} ${o.externalId}`))) continue;
    const why = classifyRole(theirs[0].title, theirs[0].tags ?? [], theirs[0].description ?? '').reason;
    add(`board:${board.slug}`, board.company, `has ${theirs.length} jobs for developers open, and the filter rules leave out all of them${why ? ` (${why})` : ''}`);
  }

  const odd = added.filter(({ salary_min_usd: lo, salary_max_usd: hi }) => lo != null && (hi > 1_500_000 || hi < 1_500 || hi > lo * 8));
  if (odd.length) add('pay', 'The pay', `looks misread for ${some(odd)}`);
  const broken = added.filter((j) => BROKEN_NAME.test(`${j.title} ${j.company ?? ''}`));
  if (broken.length) add('names', 'Names', `came in broken: ${some(broken)}`);
  const unseen = added.filter((j) => j.filter_status === 'pending' && j.posting_state !== 'gone' && DEV_TITLE.test(j.title) && now - new Date(j.posted_at ?? now) < STALE_DAYS * DAY);
  if (unseen.length >= 10) add('unseen', `${unseen.length} jobs for developers`, 'were more than two weeks old when Navlen first saw them, so it left them out');

  const both = scores.filter((s) => s.quick != null && s.full != null);
  if (both.length >= 10) {
    const over = Math.round(average(both.map((s) => s.quick - s.full)));
    const low = both.filter((s) => s.full < 55).length;
    if (over >= 15) add('quick', 'The quick score', `was ${over} points above the full one on average, so it may pick the wrong jobs`);
    else if (low >= both.length / 2) add('low', `${low} of ${both.length} full scores`, 'ended below 55: the quick score lets too much through');
  }

  if (lastRunAt && now - new Date(lastRunAt) > 2.5 * DAY) add('gap', 'There was no run', `for ${Math.round((now - new Date(lastRunAt)) / DAY)} days. Jobs that came and went in between are missing`);
  return out;
}

/** Look back at a run that is about to end. Returns what checksOf finds. */
export async function checkRun({ runId, runDate, report, fetched, listings }) {
  const p = await getDb();
  const [[run]] = await p.query('SELECT started_at FROM pipeline_runs WHERE id = ?', [runId]);
  const since = run?.started_at ?? new Date(Date.now() - 3 * 3600e3);
  const [[[before]], [health], [added], [scores]] = await Promise.all([
    p.query("SELECT MAX(finished_at) AS at FROM pipeline_runs WHERE id <> ? AND status IN ('ok', 'partial')", [runId ?? 0]),
    // Only runs that had this check: before it, some sources were read in another way.
    p.query(`SELECT h.source, h.fetched_count AS n FROM source_health h JOIN pipeline_runs r ON h.run_at BETWEEN r.started_at AND r.finished_at
             WHERE r.checks IS NOT NULL AND r.started_at >= NOW() - INTERVAL 21 DAY AND h.error_message IS NULL`),
    p.query('SELECT title, company, filter_status, posting_state, posted_at, salary_min_usd, salary_max_usd FROM jobs WHERE first_seen_at >= ?', [since]),
    p.query("SELECT quick_score AS quick, COALESCE(pro_score, score) AS `full` FROM scored_jobs WHERE run_date = ? AND stage = 'full'", [runDate]),
  ]);
  const usual = {};
  for (const { source, n } of health) (usual[source] ??= []).push(Number(n));
  return checksOf({ report, fetched, listings, usual, added, scores, lastRunAt: before?.at ?? null });
}
