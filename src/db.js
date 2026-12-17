import mysql from 'mysql2/promise';
import { factsOf } from './facts.js';
import { runMigrations } from './migrate.js';
import { ensureDatabase, login } from './mysql.js';
import { isFree } from './plan.js';

// SQL condition: a job counts as fresh if it was posted (or, with no posting date, first
// seen) within `days` (the run.expireAfterDays setting). Expects the jobs table aliased as j.
export function freshJobSql(days) {
  return `COALESCE(j.posted_at, j.first_seen_at) >= NOW() - INTERVAL ${Math.max(1, Math.floor(Number(days) || 30))} DAY`;
}

/** How old a job may be when Navlen first sees it: runs get missed, and sites send jobs late. */
export const LATE_DAYS = 14;
/** SQL condition: a job is new if it was posted within `days`, or first seen within them and not much older. */
export function newJobSql(days) {
  const n = Math.max(1, Math.floor(Number(days) || 3));
  return `(${freshJobSql(n)} OR (j.first_seen_at >= NOW() - INTERVAL ${n} DAY AND ${freshJobSql(LATE_DAYS)}))`;
}

/** SQL condition: a job with a quick score waits this long for a full one. The best ones go first, so old ones only fill what's left. */
export const waitingJobSql = (days) => freshJobSql(Math.max(LATE_DAYS, Number(days) || 0));

// Hidden companies (company_flags) are left out of the dashboard lists and counts.
export const NOT_HIDDEN_SQL = `NOT EXISTS (SELECT 1 FROM company_flags cf
  WHERE cf.hidden = 1 AND cf.company_key = LOWER(TRIM(j.company)))`;

/** The posting is gone (see src/postings.js): no AI call is spent on such a job. */
export const NOT_GONE_SQL = "COALESCE(j.posting_state, '') <> 'gone'";

/** Under this many characters a posting is a title and a few lines, whatever the settings say. */
export const THIN_CHARS = 600;

let opening = null; // the pool, as a promise

function jsonField(v) {
  if (v == null) return null;
  if (typeof v === 'object') return v;
  try { return JSON.parse(v); } catch { return null; }
}

/** A job as the AI calls expect it, or null. */
export async function loadJobForAi(id) {
  const p = await getDb();
  const [rows] = await p.query('SELECT * FROM jobs WHERE id = ?', [id]);
  if (!rows.length) return null;
  const r = rows[0];
  return {
    id: r.id, externalId: r.external_id, title: r.title, company: r.company, location: r.location, url: r.url,
    tags: jsonField(r.tags) ?? [], description: r.description || '',
    source: r.source, salaryMinUsd: r.salary_min_usd, salaryMaxUsd: r.salary_max_usd,
    visaSignal: r.visa_signal, workMode: r.work_mode,
  };
}

/** Record one Gmail check (see migrations/0006_autopilot.sql). */
export async function recordInboxSync(trigger, result) {
  const p = await getDb();
  // Seen messages come back on every check; count only the new ones.
  const fresh = (result?.updates || []).filter((u) => !u.eventDeduped);
  const moved = fresh.filter((u) => u.promoted).length;
  await p.execute(
    'INSERT INTO inbox_syncs (`trigger`, ok, scanned, matched, moved, error) VALUES (?, ?, ?, ?, ?, ?)',
    [
      trigger, result?.ok ? 1 : 0, result?.scanned ?? null, result?.ok ? fresh.length : null, result?.ok ? moved : null,
      result?.ok ? null : String(result?.message || result?.error || 'unknown error').slice(0, 500),
    ]
  );
}

export async function getLastInboxSync() {
  const p = await getDb();
  const [[row]] = await p.query('SELECT * FROM inbox_syncs ORDER BY id DESC LIMIT 1');
  return row
    ? { at: row.started_at, trigger: row.trigger, ok: !!row.ok, scanned: row.scanned, matched: row.matched, moved: row.moved, error: row.error }
    : null;
}

/** When Gmail was last read without trouble, or null. */
export async function lastInboxSyncOk() {
  const p = await getDb();
  const [[row]] = await p.query('SELECT MAX(started_at) AS at FROM inbox_syncs WHERE ok = 1');
  return row.at;
}

/** The connections to MySQL, once the database is there and up to date. Everyone who asks meanwhile waits for the same ones. */
export function getDb() {
  opening ??= openDb().catch((e) => {
    opening = null; // the next one who asks tries again
    throw e;
  });
  return opening;
}

async function openDb() {
  await ensureDatabase(process.env.MYSQL_DATABASE);
  const pool = mysql.createPool({
    ...login(),
    database: process.env.MYSQL_DATABASE,
    waitForConnections: true,
    connectionLimit: 10,
    namedPlaceholders: true,
    // MySQL writes NOW()/CURRENT_TIMESTAMP in UTC. The default ('local') read those
    // values as local time, so every timestamp in the app was off by the UTC offset.
    timezone: 'Z',
  });
  try {
    await runMigrations(pool, process.env.MYSQL_DATABASE);
  } catch (e) {
    await pool.end().catch(() => {});
    throw e;
  }
  return pool;
}

export { databaseTrouble } from './mysql.js';

export async function logSourceHealth(source, fetchedCount, durationMs, errorMessage) {
  const p = await getDb();
  await p.execute(
    `INSERT INTO source_health (source, fetched_count, duration_ms, error_message) VALUES (?, ?, ?, ?)`,
    [source, fetchedCount, durationMs ?? null, errorMessage ?? null]
  );
}

/**
 * A source that had nothing to read. It only counts for one that has brought in jobs before: then it
 * has gone quiet, and the log says so after a week. Any other was never set up.
 */
export async function logQuietSource(source, durationMs, note) {
  const p = await getDb();
  await p.execute(
    `INSERT INTO source_health (source, fetched_count, duration_ms, error_message)
     SELECT ?, 0, ?, ? FROM DUAL WHERE EXISTS (SELECT 1 FROM (SELECT 1 FROM source_health WHERE source = ? AND fetched_count > 0 LIMIT 1) brought)`,
    [source, durationMs ?? null, note, source]
  );
}

export async function getSourceHealth(days = 30) {
  const p = await getDb();
  // Per-run rows (not per-day aggregates) so the widget can show:
  //   "latest" = jobs from the most recent single fetch
  //   "in DB"  = actual distinct jobs from that source currently in jobs table
  //   sparkline = last N individual runs
  const [runs] = await p.query(
    `SELECT source, run_at, fetched_count, error_message
     FROM source_health
     WHERE run_at >= NOW() - INTERVAL ? DAY
     ORDER BY source, run_at DESC`,
    [days]
  );
  const [dbCounts] = await p.query(
    `SELECT source, COUNT(*) AS n FROM jobs WHERE filter_status != 'rejected' GROUP BY source`
  );
  const dbBySource = Object.fromEntries(dbCounts.map((r) => [r.source, Number(r.n)]));
  return runs.map((r) => ({
    source: r.source,
    runAt: r.run_at,
    jobs: Number(r.fetched_count),
    lastError: r.error_message,
    inDb: dbBySource[r.source] ?? 0,
  }));
}

export async function addApplicationEvent(jobId, eventType, notes, emailMessageId) {
  const p = await getDb();
  if (emailMessageId) {
    const [existing] = await p.query(
      `SELECT id FROM application_events WHERE job_id = ? AND email_message_id = ? AND event_type = ? LIMIT 1`,
      [jobId, emailMessageId, eventType]
    );
    if (existing.length) return { inserted: false, id: existing[0].id };
  }
  const [r] = await p.execute(
    `INSERT INTO application_events (job_id, event_type, notes, email_message_id) VALUES (?, ?, ?, ?)`,
    [jobId, eventType, notes ?? null, emailMessageId ?? null]
  );
  return { inserted: true, id: r.insertId };
}

/**
 * "New" matches waiting for a decision: fully scored at or above the match score, status
 * still new, not filtered out or hidden, and fresh. Quick-scored jobs don't count until
 * they get a full score.
 */
export async function countActionableNew({ expireAfterDays, matchScore }) {
  const p = await getDb();
  const [[row]] = await p.query(
    `SELECT COUNT(*) AS n FROM jobs j JOIN scored_jobs s ON s.job_id = j.id
     WHERE j.application_status = 'new' AND j.filter_status <> 'rejected'
       AND s.stage = 'full' AND COALESCE(s.pro_score, s.score) >= ? AND ${NOT_GONE_SQL}
       AND ${freshJobSql(expireAfterDays)} AND ${NOT_HIDDEN_SQL}`,
    [Number(matchScore)]
  );
  return Number(row.n);
}

/** All-time count per status. "new" uses countActionableNew(). */
export async function getApplicationFunnel({ expireAfterDays, matchScore }) {
  const p = await getDb();
  const [byStatus] = await p.query(
    `SELECT application_status AS status, COUNT(*) AS n
     FROM jobs
     WHERE application_status <> 'new'
     GROUP BY application_status`
  );
  const [bySource] = await p.query(
    `SELECT j.source, j.application_status AS status, COUNT(*) AS n
     FROM jobs j
     WHERE j.application_status IN ('applied','interested','interviewing','offer','rejected_by_employer','no_answer')
     GROUP BY j.source, j.application_status`
  );
  return {
    byStatus: [
      { status: 'new', count: await countActionableNew({ expireAfterDays, matchScore }) },
      ...byStatus.map((r) => ({ status: r.status, count: Number(r.n) })),
    ],
    bySource: bySource.map((r) => ({ source: r.source, status: r.status, count: Number(r.n) })),
  };
}

// --- pipeline run records (see migrations/0002_pipeline_runs.sql) ---

/** settings: the values this run uses, kept with the run record. */
export async function startPipelineRun(runDate, trigger, settings = null) {
  const p = await getDb();
  const [r] = await p.execute(
    `INSERT INTO pipeline_runs (run_date, \`trigger\`, status, settings) VALUES (?, ?, 'running', ?)`,
    [runDate, trigger, settings ? JSON.stringify(settings) : null]
  );
  return r.insertId;
}

const RUN_COUNTERS = ['fetched', 'inserted', 'kept', 'rejected', 'embedded', 'embed_failed',
  'quick_scored', 'quick_failed', 'flash_scored', 'flash_failed', 'pro_scored', 'pro_failed',
  'kits_built', 'kits_failed'];

export async function finishPipelineRun(id, { status, counts = {}, error = null, warnings = [], checks = null }) {
  if (!id) return;
  const p = await getDb();
  const sets = ['status = ?', 'finished_at = NOW()', 'error_message = ?', 'warnings = ?', 'checks = ?'];
  const params = [status, error, JSON.stringify(warnings.slice(0, 50)), checks && JSON.stringify(checks)];
  for (const k of RUN_COUNTERS) {
    if (counts[k] !== undefined) {
      sets.push(`${k} = ?`);
      params.push(counts[k]);
    }
  }
  params.push(id);
  await p.execute(`UPDATE pipeline_runs SET ${sets.join(', ')} WHERE id = ?`, params);
}

export async function getLastPipelineRun() {
  const p = await getDb();
  const [[row]] = await p.query(
    `SELECT *, DATE_FORMAT(run_date, '%Y-%m-%d') AS run_date_str,
            TIMESTAMPDIFF(SECOND, started_at, NOW()) AS age_seconds
     FROM pipeline_runs ORDER BY id DESC LIMIT 1`
  );
  if (!row) return null;
  return {
    id: row.id,
    runDate: row.run_date_str,
    ageSeconds: Number(row.age_seconds),
    trigger: row.trigger,
    status: row.status,
    startedAt: row.started_at,
    finishedAt: row.finished_at,
    counts: Object.fromEntries(RUN_COUNTERS.map((k) => [k, row[k]])),
    error: row.error_message,
    warnings: parseJson(row.warnings) ?? [],
    checks: parseJson(row.checks) ?? [],
    digestSentAt: row.digest_sent_at,
  };
}

/** Runs of one local date, newest first (the scheduler decides from these whether to run). */
export async function getPipelineRunsOn(runDate) {
  const p = await getDb();
  const [rows] = await p.query(
    `SELECT id, \`trigger\`, status, started_at, finished_at, digest_sent_at,
            TIMESTAMPDIFF(SECOND, started_at, NOW()) AS age_seconds
     FROM pipeline_runs WHERE run_date = ? ORDER BY id DESC`,
    [runDate]
  );
  return rows.map((r) => ({
    id: r.id, trigger: r.trigger, status: r.status, startedAt: r.started_at, finishedAt: r.finished_at,
    digestSentAt: r.digest_sent_at, ageSeconds: Number(r.age_seconds),
  }));
}

export async function getPipelineRun(id) {
  const p = await getDb();
  const [[row]] = await p.query(
    `SELECT *, DATE_FORMAT(run_date, '%Y-%m-%d') AS run_date_str FROM pipeline_runs WHERE id = ?`,
    [id]
  );
  if (!row) return null;
  return {
    id: row.id, runDate: row.run_date_str, trigger: row.trigger, status: row.status,
    startedAt: row.started_at, finishedAt: row.finished_at,
    counts: Object.fromEntries(RUN_COUNTERS.map((k) => [k, row[k]])),
    error: row.error_message, warnings: parseJson(row.warnings) ?? [], checks: parseJson(row.checks) ?? [], digestSentAt: row.digest_sent_at,
  };
}

/** Add a warning to a finished run; an 'ok' run becomes 'partial' so the dashboard shows it. */
export async function addRunWarning(runId, warning) {
  const p = await getDb();
  await p.execute(
    `UPDATE pipeline_runs
     SET warnings = JSON_ARRAY_APPEND(COALESCE(warnings, JSON_ARRAY()), '$', ?),
         status = IF(status = 'ok', 'partial', status)
     WHERE id = ?`,
    [String(warning).slice(0, 1000), runId]
  );
}

export async function markDigestSent(runId) {
  const p = await getDb();
  await p.execute('UPDATE pipeline_runs SET digest_sent_at = NOW() WHERE id = ?', [runId]);
}

/** Jobs fully scored today per company, so a second run the same day respects the cap. */
export async function getScoredCountsByCompany(runDate) {
  const p = await getDb();
  const [rows] = await p.query(
    `SELECT LOWER(TRIM(j.company)) AS company, COUNT(*) AS n
     FROM scored_jobs s JOIN jobs j ON j.id = s.job_id
     WHERE s.run_date = ? AND s.stage = 'full' AND j.company IS NOT NULL AND TRIM(j.company) <> ''
     GROUP BY LOWER(TRIM(j.company))`,
    [runDate]
  );
  return new Map(rows.map((r) => [r.company, Number(r.n)]));
}

export async function logApiUsage({ model, operation, promptTokens = 0, responseTokens = 0, costUsd = 0, free = false, runDate }) {
  const p = await getDb();
  const date = runDate || (() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  })();
  await p.execute(
    `INSERT INTO api_usage (model, operation, prompt_tokens, response_tokens, cost_usd, free, run_date)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [model, operation, promptTokens, responseTokens, costUsd, free ? 1 : 0, date]
  );
}

const USED_UP = 'used_up';

/**
 * A free call that Google answered with an error counts as one of the day's calls too. And when it
 * says that a model's day is used up, that is worth more than our own count.
 */
export async function logRefusal(model, operation, error) {
  if (!isFree() || !(error.status || error.news)) return;
  await logApiUsage({ model, operation: error.news ? USED_UP : operation, free: true }).catch(() => {});
}

/** Free calls per model since a moment: { model: calls }, Infinity when Google said they're used up. */
export async function getFreeCalls(since) {
  const p = await getDb();
  const [rows] = await p.query(
    `SELECT model, COUNT(*) AS calls, MAX(operation = ?) AS used_up
     FROM api_usage WHERE free = 1 AND ts >= ? GROUP BY model`,
    [USED_UP, since]
  );
  return Object.fromEntries(rows.map((r) => [r.model, Number(r.used_up) ? Infinity : Number(r.calls)]));
}

export async function getApiUsage(days = 30) {
  const p = await getDb();
  const [byDay] = await p.query(
    `SELECT run_date AS day, SUM(cost_usd) AS cost, SUM(prompt_tokens + response_tokens) AS tokens, COUNT(*) AS calls
     FROM api_usage WHERE run_date >= (CURDATE() - INTERVAL ? DAY)
     GROUP BY run_date ORDER BY run_date DESC`,
    [days]
  );
  const [byModel] = await p.query(
    `SELECT model, operation, SUM(cost_usd) AS cost, SUM(prompt_tokens) AS prompt_tokens, SUM(response_tokens) AS response_tokens, COUNT(*) AS calls
     FROM api_usage WHERE run_date >= (CURDATE() - INTERVAL ? DAY)
     GROUP BY model, operation ORDER BY cost DESC`,
    [days]
  );
  const [totals] = await p.query(
    `SELECT SUM(cost_usd) AS total_cost, SUM(prompt_tokens + response_tokens) AS total_tokens, COUNT(*) AS total_calls
     FROM api_usage WHERE run_date >= (CURDATE() - INTERVAL ? DAY)`,
    [days]
  );
  return {
    totals: {
      cost: Number(totals[0].total_cost || 0),
      tokens: Number(totals[0].total_tokens || 0),
      calls: Number(totals[0].total_calls || 0),
    },
    byDay: byDay.map((r) => ({
      day: r.day instanceof Date ? `${r.day.getFullYear()}-${String(r.day.getMonth() + 1).padStart(2, '0')}-${String(r.day.getDate()).padStart(2, '0')}` : r.day,
      cost: Number(r.cost),
      tokens: Number(r.tokens),
      calls: Number(r.calls),
    })),
    byModel: byModel.map((r) => ({
      model: r.model,
      operation: r.operation,
      cost: Number(r.cost),
      promptTokens: Number(r.prompt_tokens),
      responseTokens: Number(r.response_tokens),
      calls: Number(r.calls),
    })),
  };
}

export async function getJobTimeline(jobId) {
  const p = await getDb();
  const [rows] = await p.query(
    `SELECT id, event_type AS eventType, occurred_at AS occurredAt, notes
     FROM application_events WHERE job_id = ? ORDER BY occurred_at ASC`,
    [jobId]
  );
  return rows;
}

/**
 * Every place a job is put up for, one a line, and those its employer's own site gives. Those count for more than
 * what a job site makes of them: "Anywhere in the World" for a job that is "Remote, Canada" there.
 */
const OWN_SQL = "jp.source IN ('greenhouse', 'ashby', 'lever')";
const PLACES_SQL = `(SELECT GROUP_CONCAT(DISTINCT jp.location SEPARATOR '\\n') FROM job_postings jp WHERE jp.job_id = j.id AND jp.gone_at IS NULL) AS places,
  (SELECT GROUP_CONCAT(DISTINCT jp.location SEPARATOR '\\n') FROM job_postings jp WHERE jp.job_id = j.id AND jp.gone_at IS NULL AND ${OWN_SQL}) AS own_places`;
/** A row's { location, places }: the place it is shown with, or the first its employer gives when that is another one, and the rest. */
export function placesOfRow({ location, places, own_places: own }) {
  const all = (own ?? places ?? '').split('\n').filter(Boolean);
  const shown = !own || all.includes(location) ? location : all[0];
  return { location: shown, places: all.filter((x) => x !== shown).join('\n') || null };
}

export async function getNewJobsForRun(maxAgeDays) {
  const p = await getDb();
  const [rows] = await p.query(
    `SELECT j.*, ${PLACES_SQL} FROM jobs j
     LEFT JOIN scored_jobs s ON s.job_id = j.id
     WHERE s.job_id IS NULL
       AND j.filter_status <> 'rejected' AND ${NOT_GONE_SQL}
       AND ${newJobSql(maxAgeDays)}
     ORDER BY
       j.embedding_similarity DESC,
       CASE j.source
         WHEN 'greenhouse' THEN 1
         WHEN 'lever' THEN 1
         WHEN 'ashby' THEN 1
         WHEN 'linkedin_alerts' THEN 2
         WHEN 'indeed_alerts' THEN 2
         WHEN 'linkedin' THEN 2
         WHEN 'remotive' THEN 3
         WHEN 'himalayas' THEN 4
         WHEN 'weworkremotely' THEN 5
         WHEN 'remoteok' THEN 6
         WHEN 'arbeitnow' THEN 7
         WHEN 'hackernews' THEN 8
         ELSE 9
       END,
       j.posted_at DESC,
       j.first_seen_at DESC`
  );
  return rows.map(rowToJob);
}

export async function setFilterStatus(jobId, status, reason) {
  const p = await getDb();
  await p.execute(
    `UPDATE jobs SET filter_status = :status, filter_reason = :reason WHERE id = :id`,
    { status, reason: reason ?? null, id: jobId }
  );
}

/** The filterable copies of a score's analysis (scored_jobs.visa_outlook and so on). */
function analysisColumns(a) {
  return {
    visa_outlook: a?.visaOutlook ?? null,
    seniority_fit: a?.seniorityFit ?? null,
    location_fit: a?.locationFit ?? null,
    missing_skills: a ? Math.min(255, a.missingSkills?.length ?? 0) : null,
  };
}

/**
 * Save a full score (scoreJob's result). The filterable analysis columns follow it unless
 * a structured Pro score exists, which takes precedence.
 */
export async function saveScore(jobId, runDate, result) {
  const p = await getDb();
  await p.execute(
    `INSERT INTO scored_jobs (job_id, score, reasoning, cover_letter, ats_bullets, analysis, prompt_version_id, run_date, stage,
                              visa_outlook, seniority_fit, location_fit, missing_skills)
     VALUES (:job_id, :score, :reasoning, :cover_letter, :ats_bullets, CAST(:analysis AS JSON), :prompt_version_id, :run_date, 'full',
             :visa_outlook, :seniority_fit, :location_fit, :missing_skills)
     ON DUPLICATE KEY UPDATE score=VALUES(score), reasoning=VALUES(reasoning),
       cover_letter=VALUES(cover_letter), ats_bullets=VALUES(ats_bullets),
       analysis=VALUES(analysis), prompt_version_id=VALUES(prompt_version_id),
       scored_at=CURRENT_TIMESTAMP, run_date=VALUES(run_date), stage='full',
       visa_outlook=IF(pro_analysis IS NULL, VALUES(visa_outlook), visa_outlook),
       seniority_fit=IF(pro_analysis IS NULL, VALUES(seniority_fit), seniority_fit),
       location_fit=IF(pro_analysis IS NULL, VALUES(location_fit), location_fit),
       missing_skills=IF(pro_analysis IS NULL, VALUES(missing_skills), missing_skills)`,
    {
      job_id: jobId,
      score: result.score,
      reasoning: result.reasoning ?? null,
      cover_letter: result.coverLetter ?? null,
      ats_bullets: JSON.stringify(result.atsBullets ?? []),
      analysis: result.analysis ? JSON.stringify(result.analysis) : null,
      prompt_version_id: result.promptVersionId ?? null,
      run_date: runDate,
      ...analysisColumns(result.analysis),
    }
  );
}

/**
 * A quick first-pass score. It never replaces a full score: on a fully scored job only
 * the quick_* columns change.
 */
export async function saveQuickScore(jobId, runDate, score, reason, promptVersionId = null) {
  const p = await getDb();
  await p.execute(
    `INSERT INTO scored_jobs (job_id, score, reasoning, run_date, stage, quick_score, quick_reason, quick_scored_at, quick_prompt_version_id)
     VALUES (:job_id, :score, :reason, :run_date, 'quick', :score, :reason, NOW(), :prompt_version_id)
     ON DUPLICATE KEY UPDATE
       score = IF(stage = 'quick', VALUES(score), score),
       reasoning = IF(stage = 'quick', VALUES(reasoning), reasoning),
       run_date = IF(stage = 'quick', VALUES(run_date), run_date),
       quick_score = VALUES(quick_score), quick_reason = VALUES(quick_reason), quick_scored_at = NOW(),
       quick_prompt_version_id = VALUES(quick_prompt_version_id)`,
    { job_id: jobId, score, reason: String(reason ?? '').slice(0, 500), run_date: runDate, prompt_version_id: promptVersionId }
  );
}

/**
 * Quick-scored jobs still waiting for a full score: status new, not filtered out,
 * not too old (waitingJobSql). Ordered best first, a point less for every day it has been up: a fresh 88 goes
 * before a 95 from two weeks ago, which many have applied to by now.
 */
export async function getQuickScoredCandidates(maxAgeDays) {
  const p = await getDb();
  const [rows] = await p.query(
    `SELECT j.*, s.quick_score, s.quick_reason, ${PLACES_SQL} FROM jobs j
     JOIN scored_jobs s ON s.job_id = j.id
     WHERE s.stage = 'quick'
       AND j.application_status = 'new'
       AND j.filter_status <> 'rejected' AND ${NOT_GONE_SQL}
       AND ${waitingJobSql(maxAgeDays)}
     ORDER BY s.quick_score - GREATEST(0, DATEDIFF(NOW(), COALESCE(j.posted_at, j.first_seen_at))) DESC, j.embedding_similarity DESC, j.first_seen_at DESC`
  );
  return rows.map((r) => ({ ...rowToJob(r), quickScore: r.quick_score, quickReason: r.quick_reason }));
}

/** Gemini spend recorded for one local date, in USD. */
export async function getSpendOn(runDate) {
  const p = await getDb();
  const [[row]] = await p.query('SELECT COALESCE(SUM(cost_usd), 0) AS cost FROM api_usage WHERE run_date = ?', [runDate]);
  return Number(row.cost);
}

export async function saveInterviewPrep(jobId, prep) {
  const p = await getDb();
  await p.execute(
    `UPDATE scored_jobs SET interview_prep = ?, interview_prep_at = NOW() WHERE job_id = ?`,
    [JSON.stringify(prep), jobId]
  );
}

export async function getInterviewPrep(jobId) {
  const p = await getDb();
  const [rows] = await p.query(
    `SELECT interview_prep, interview_prep_at FROM scored_jobs WHERE job_id = ? LIMIT 1`,
    [jobId]
  );
  if (!rows.length) return null;
  return {
    prep: parseJson(rows[0].interview_prep),
    generatedAt: rows[0].interview_prep_at,
  };
}

/**
 * Drop a job's Pro score, for a re-score that doesn't run Pro: otherwise the old Pro
 * verdict would keep overriding the new full score.
 */
export async function clearProScore(jobId) {
  const p = await getDb();
  await p.execute(
    `UPDATE scored_jobs SET pro_score = NULL, pro_reasoning = NULL, pro_cover_letter = NULL, pro_ats_bullets = NULL,
       pro_analysis = NULL, pro_prompt_version_id = NULL, pro_scored_at = NULL
     WHERE job_id = ?`,
    [jobId]
  );
}

export async function saveProScore(jobId, result) {
  const p = await getDb();
  const cols = analysisColumns(result.analysis);
  await p.execute(
    `UPDATE scored_jobs SET pro_score = ?, pro_reasoning = ?, pro_cover_letter = ?, pro_ats_bullets = ?,
       pro_analysis = CAST(? AS JSON), pro_prompt_version_id = ?, pro_scored_at = NOW(),
       visa_outlook = COALESCE(?, visa_outlook), seniority_fit = COALESCE(?, seniority_fit),
       location_fit = COALESCE(?, location_fit), missing_skills = COALESCE(?, missing_skills)
     WHERE job_id = ?`,
    [
      result.score, result.reasoning ?? null, result.coverLetter ?? null, JSON.stringify(result.atsBullets ?? []),
      result.analysis ? JSON.stringify(result.analysis) : null, result.promptVersionId ?? null,
      cols.visa_outlook, cols.seniority_fit, cols.location_fit, cols.missing_skills,
      jobId,
    ]
  );
}

/** Replace a score's letter with a newer one, in the place it is read from: the Pro score's, if that has one. */
export async function saveLetter(jobId, letter) {
  const p = await getDb();
  await p.execute(
    `UPDATE scored_jobs SET cover_letter = IF(COALESCE(pro_cover_letter, '') = '', :letter, cover_letter),
       pro_cover_letter = IF(COALESCE(pro_cover_letter, '') = '', pro_cover_letter, :letter), letter_written_at = NOW()
     WHERE job_id = :id`,
    { letter, id: jobId }
  );
}

/** Store a posting's fuller text, which came later, and read its facts again. */
export async function updateJobDescription(job, description) {
  const p = await getDb();
  const facts = factsOf({ title: job.title, location: job.location, description });
  // What was known before stays where the text doesn't say: the source may have sent it.
  if (facts.work_mode === 'unknown') delete facts.work_mode;
  if (facts.salary_min_usd == null) for (const key of Object.keys(facts)) if (key.startsWith('salary_')) delete facts[key];
  await p.query('UPDATE jobs SET ? WHERE id = ?', [{ description, ...facts }, job.id]);
  Object.assign(job, { description, visaSignal: facts.visa_signal }, facts.work_mode && { workMode: facts.work_mode }, facts.salary_max_usd != null && { salaryMaxUsd: facts.salary_max_usd });
}

/**
 * Only one pipeline run at a time, whether started from the terminal, the dashboard or
 * the scheduler. Returns a release function, or null when another run holds the lock.
 * MySQL frees the lock by itself if the process dies.
 */
export async function acquirePipelineLock() {
  const conn = await (await getDb()).getConnection();
  const [[row]] = await conn.query("SELECT GET_LOCK('navlen_pipeline', 0) AS got");
  if (Number(row.got) !== 1) {
    conn.release();
    return null;
  }
  return async () => {
    await conn.query("SELECT RELEASE_LOCK('navlen_pipeline')").catch(() => {});
    conn.release();
  };
}

export async function saveEmbedding(jobId, embedding, similarity) {
  const p = await getDb();
  await p.execute(
    `UPDATE jobs SET embedding = ?, embedding_similarity = ? WHERE id = ?`,
    [JSON.stringify(embedding), similarity, jobId]
  );
}

export async function getJobsNeedingEmbedding(jobIds) {
  if (!jobIds.length) return [];
  const p = await getDb();
  const [rows] = await p.query(
    `SELECT * FROM jobs WHERE id IN (?) AND embedding IS NULL`,
    [jobIds]
  );
  return rows.map(rowToJob);
}

/**
 * Your past decisions for a prompt (src/skips.js): the last jobs you wanted, and the last ones you skipped for a
 * reason. Asked for apart, so that closing many old applications at once doesn't push out the skips.
 */
export async function getCalibrationExamples({ wanted = 5, skips = 10 } = {}) {
  const p = await getDb();
  const last = async (where, limit) => {
    const [rows] = await p.query(
      `SELECT j.title, j.company, j.location, j.work_mode, j.salary_min_usd, j.salary_max_usd, j.salary_currency, j.skip_reason,
              COALESCE(s.pro_score, s.score) AS score, COALESCE(s.pro_analysis, s.analysis) AS analysis
       FROM jobs j LEFT JOIN scored_jobs s ON s.job_id = j.id
       WHERE ${where} ORDER BY j.status_updated_at DESC LIMIT ?`,
      [limit]
    );
    return rows.map(({ analysis, ...job }) => ({ ...job, missing: parseJson(analysis)?.missingSkills ?? [] }));
  };
  const [applied, skipped] = await Promise.all([
    last("j.application_status IN ('applied', 'interested', 'no_answer')", wanted), // you wanted these, answer or not
    last("j.application_status = 'skipped' AND j.skip_reason <> 'closed'", skips),
  ]);
  return { applied, skipped };
}

export async function closeDb() {
  const pool = await opening?.catch(() => null);
  opening = null;
  await pool?.end();
}

function rowToJob(r) {
  return {
    id: r.id,
    source: r.source,
    externalId: r.external_id,
    title: r.title,
    company: r.company,
    ...placesOfRow(r),
    url: r.url,
    tags: parseJson(r.tags) ?? [],
    description: r.description,
    postedAt: r.posted_at,
    firstSeenAt: r.first_seen_at,
    filterStatus: r.filter_status,
    filterReason: r.filter_reason,
    applicationStatus: r.application_status ?? 'new',
    applicationNotes: r.application_notes ?? null,
    statusUpdatedAt: r.status_updated_at ?? null,
    salaryMinUsd: r.salary_min_usd ?? null,
    salaryMaxUsd: r.salary_max_usd ?? null,
    salaryCurrency: r.salary_currency ?? null,
    salaryPeriod: r.salary_period ?? null,
    visaSignal: r.visa_signal ?? 'unknown',
    workMode: r.work_mode ?? 'unknown',
    embeddingSimilarity: r.embedding_similarity ?? null,
  };
}

function parseJson(v) {
  if (v == null) return null;
  if (typeof v === 'object') return v;
  try { return JSON.parse(v); } catch { return null; }
}
