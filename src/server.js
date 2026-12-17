import express from 'express';
import { readFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import {
  getDb,
  closeDb,
  databaseTrouble,
  getApplicationFunnel,
  getJobTimeline,
  getSourceHealth,
  getApiUsage,
  getFreeCalls,
  saveInterviewPrep,
  getInterviewPrep,
  countActionableNew,
  getLastPipelineRun,
  getPipelineRun,
  getPipelineRunsOn,
  THIN_CHARS,
  updateJobDescription,
  saveScore,
  saveProScore,
  clearProScore,
  getCalibrationExamples,
  loadJobForAi,
  recordInboxSync,
  getLastInboxSync,
} from './db.js';
import { localOnly, bookmarkletKey, checkBookmarkletKey, getBookmarkletSecret } from './local-only.js';
import { loadSettings, listSettings, saveSetting, resetSetting, SettingError } from './settings.js';
import {
  ConfigError,
  RULE_KINDS,
  getSourceSwitches, setSourceEnabled,
  listSearchQueries, createSearchQuery, updateSearchQuery, deleteSearchQuery,
  listCompanyBoards, createCompanyBoard, updateCompanyBoard, deleteCompanyBoard,
  listFilterRules, createFilterRule, updateFilterRule, deleteFilterRule,
  listCompanyFlags, setCompanyFlag,
} from './config-store.js';
import { compileRules, validateRule } from './rules.js';
import { ALL_SOURCES, isSourceOn, isSourceReady, readsLinkedInPages } from './sources/index.js';
import { isLinkedInJob, readLinkedInJob } from './sources/linkedin.js';
import { buildDigest, sendDigest, verifyMailer } from './digest.js';
import { getScheduleStatus } from './schedule-status.js';
import { generateInterviewPrep, scoreJob, previewPrompt } from './gemini.js';
import { QuotaError } from './genai.js';
import { isFree, needsKey, quotaOf, quotaStart } from './plan.js';
import { buildCoverLetterPdf, buildResumePdf } from './pdf.js';
import { loadResume, pickProfile } from './profiles.js';
import { KeyError, saveGeminiKey } from './gemini-key.js';
import { missingIn, readResume, saveResume } from './resume.js';
import { ResumeError } from './resume-file.js';
import { readResumeFile } from './resume-reader.js';
import { syncInbox } from './inbox.js';
import { redactConfidential, redactDeep } from './confidential.js';
import { settleGaps } from './gaps.js';
import { SKIP_REASONS, setSkipReason } from './skips.js';
import { localDateStr } from './dates.js';
import { loadProfile, saveProfile, listProfileFields, resumeForPrompt, ProfileError } from './candidate.js';
import { compareResume, skillsNotYours } from './claims.js';
import { learnNext, listJobs, listPipeline } from './cards.js';
import { payOf } from './salary.js';
import { loadLogo, logosOf } from './logos.js';
import { placeOf } from './places.js';
import {
  listPrompts, savePromptVersion, activatePromptVersion, validatePromptBody, PromptError, PLACEHOLDERS, PROMPT_KINDS,
} from './prompts.js';
import {
  getKit, getKitSummaries, saveKit, deleteKit, computeCoverage, cleanKitResume, cleanKeywords, currentKit, keptLines, keepLine, KitError,
} from './kit.js';
import {
  cleanPosting, listActivity, dueFollowUps, setFollowUp, parseFollowUpAt, changeStatus,
  listContacts, addContact, updateContact, deleteContact, TrackerError,
} from './tracker.js';
import { answersFor, matchSponsors, sponsorLists, sponsorsOf } from './sponsors.js';
import { companiesOf } from './employers.js';
import { checkAgain, postingsOf } from './postings.js';
import { buildKit } from './autopilot.js';

// The score columns every job query returns; serializeJob reads them.
const SCORE_COLS = `s.score, s.reasoning, s.cover_letter, s.ats_bullets, s.analysis, s.prompt_version_id, s.scored_at, s.run_date,
  s.pro_score, s.pro_reasoning, s.pro_cover_letter, s.pro_ats_bullets, s.pro_analysis, s.pro_prompt_version_id, s.pro_scored_at,
  s.stage, s.quick_score, s.quick_reason, s.quick_prompt_version_id,
  s.visa_outlook, s.seniority_fit, s.location_fit, s.missing_skills`;
const funnelOpts = (settings) => ({
  expireAfterDays: settings['run.expireAfterDays'],
  matchScore: settings['run.matchScore'],
});

const app = express();
const PORT = Number(process.env.PORT || 3001);

// Only this computer may call the API (see src/local-only.js). The bookmarklet's route is the
// one other sites may read, and it checks the job's key itself.
app.use(localOnly({ open: [/^\/api\/bookmarklet\/\d+$/] }));
app.use(express.json({ limit: '1mb' }));

const isId = (v) => Number.isInteger(Number(v)) && Number(v) > 0 && Number(v) <= Number.MAX_SAFE_INTEGER;
app.param('id', (_req, res, next, id) => (/^\d+$/.test(id) && isId(id) ? next() : res.status(404).json({ error: 'not_found', message: `there is no number ${id}` })));
/** How many days back a list goes. */
const daysOf = (raw, fallback) => {
  const days = Math.round(Number(raw));
  return days > 0 ? Math.min(days, 3650) : fallback;
};
/** Why a job was skipped, or null for no reason. */
function skipReasonOf(raw) {
  if (raw !== null && !SKIP_REASONS.includes(raw)) throw new TrackerError(`not a reason to skip a job: ${raw}`);
  return raw;
}
/** Notes as they are stored: text, or null for none. */
function notesOf(raw) {
  if (raw !== null && typeof raw !== 'string') throw new TrackerError('notes are a text');
  return raw || null;
}

// npm run demo serves made-up data: nothing in it may start a run, log in to Gmail or send email.
if (process.env.NAVLEN_DEMO) {
  const off = (_req, res) => res.status(403).json({ error: 'demo', message: "That's off in the demo, which shows made-up data" });
  app.post(['/api/run-apply', '/api/inbox/sync', '/api/digest/send'], off);
  app.get('/api/digest/check', off);
  app.post('/api/jobs/:id/check', (_req, res) => res.json({ changed: false })); // its jobs aren't listed anywhere
}

app.get('/bookmarklet.js', async (_req, res, next) => {
  try {
    const js = await readFile(new URL('../web/bookmarklet.js', import.meta.url), 'utf8');
    res.setHeader('Content-Type', 'application/javascript');
    res.setHeader('Cache-Control', 'no-store');
    res.send(js);
  } catch (e) { next(e); }
});

// What the bookmarklet fills in and shows, for the one job its key belongs to. It runs on
// employers' pages, so this answers any site, but only with that job's key from the dashboard.
app.get('/api/bookmarklet/:id', async (req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  try {
    if (!checkBookmarkletKey(await getBookmarkletSecret(), req.params.id, req.query.key)) {
      return res.status(403).json({
        error: 'bad_key',
        message: 'This button is out of date. Open the job in Navlen, go on to Send it and drag a fresh one from there.',
      });
    }
    const letter = await loadCoverLetter(req.params.id);
    if (!letter) return res.status(404).json({ error: 'not_found', message: 'That job is no longer in Navlen' });
    res.json({ profile: await readProfile(), job: letter });
  } catch (e) { next(e); }
});

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, ts: new Date().toISOString() });
});

app.get('/api/runs', async (_req, res, next) => {
  try {
    const settings = await loadSettings();
    const p = await getDb();
    const [rows] = await p.query(
      `SELECT run_date, SUM(stage = 'full') AS job_count, SUM(stage = 'quick') AS quick_count,
              SUM(CASE WHEN stage = 'full' AND COALESCE(pro_score, score) >= ? THEN 1 ELSE 0 END) AS high_score_count,
              MAX(scored_at) AS last_scored_at
       FROM scored_jobs
       GROUP BY run_date
       ORDER BY run_date DESC`,
      [settings['run.matchScore']]
    );
    res.json(rows.map((r) => ({
      runDate: toDateStr(r.run_date),
      jobCount: Number(r.job_count),
      quickCount: Number(r.quick_count),
      highScoreCount: Number(r.high_score_count),
      lastScoredAt: r.last_scored_at,
    })));
  } catch (e) { next(e); }
});

app.patch('/api/jobs/bulk', async (req, res, next) => {
  try {
    const { ids, applicationStatus, applicationNotes, skipReason } = req.body || {};
    if (!Array.isArray(ids) || !ids.length || !ids.every(isId)) return res.status(400).json({ error: 'ids_required', message: 'ids are the numbers of the jobs to change' });
    if (applicationStatus !== undefined && !VALID_STATUSES.has(applicationStatus)) {
      return res.status(400).json({ error: 'invalid_status', allowed: [...VALID_STATUSES] });
    }
    const p = await getDb();
    if (applicationStatus === undefined && applicationNotes === undefined && skipReason === undefined) return res.status(400).json({ error: 'no_fields' });
    const notes = applicationNotes === undefined ? undefined : notesOf(applicationNotes);
    const reason = skipReason === undefined ? undefined : skipReasonOf(skipReason);

    const [rows] = await p.query('SELECT id FROM jobs WHERE id IN (?)', [ids]);
    const there = rows.map((r) => r.id);
    if (notes !== undefined && there.length) await p.query('UPDATE jobs SET application_notes = ? WHERE id IN (?)', [notes, there]);
    if (applicationStatus !== undefined) for (const id of there) await changeStatus(id, applicationStatus, 'bulk action');
    if (reason !== undefined && there.length) await setSkipReason(there, reason);
    res.json({ updated: there.length, ids: there });
  } catch (e) { next(e); }
});

app.get('/api/source-health/response-rate', async (_req, res, next) => {
  try {
    const p = await getDb();
    // Response rate = (jobs that progressed past 'applied' / jobs actually applied to).
    // Status is the source of truth — events (interview_invite etc.) can be noisy from
    // misclassified inbox emails, so we only count actual status transitions.
    // 'interested' is NOT counted as applied (you haven't sent the application yet).
    const [rows] = await p.query(
      `SELECT j.source,
              SUM(CASE WHEN j.application_status IN ('applied','interviewing','offer','rejected_by_employer','no_answer') THEN 1 ELSE 0 END) AS applied,
              SUM(CASE WHEN j.application_status IN ('interviewing','offer') THEN 1 ELSE 0 END) AS positive,
              SUM(CASE WHEN j.application_status = 'rejected_by_employer' THEN 1 ELSE 0 END) AS rejected
       FROM jobs j
       WHERE j.application_status IN ('applied','interviewing','offer','rejected_by_employer','no_answer')
       GROUP BY j.source
       HAVING applied > 0
       ORDER BY applied DESC`
    );
    res.json(rows.map((r) => {
      const responded = Number(r.positive) + Number(r.rejected);
      return {
        source: r.source,
        applied: Number(r.applied),
        responded,
        positive: Number(r.positive),
        rejected: Number(r.rejected),
        responseRate: r.applied > 0 ? Math.round((responded / r.applied) * 100) : 0,
      };
    }));
  } catch (e) { next(e); }
});

app.get('/api/source-health/warnings', async (_req, res, next) => {
  try {
    const p = await getDb();
    const [rows] = await p.query(
      `SELECT source, MAX(run_at) AS last_run, MAX(fetched_count) AS recent_count
       FROM source_health
       WHERE run_at >= NOW() - INTERVAL 7 DAY
         AND source NOT IN (SELECT name FROM sources WHERE enabled = 0)
       GROUP BY source
       HAVING recent_count = 0 OR last_run < NOW() - INTERVAL 2 DAY`
    );
    res.json(rows.map((r) => ({
      source: r.source,
      lastRun: r.last_run,
      recentCount: Number(r.recent_count),
      reason: r.recent_count === 0 ? 'found nothing in the last 7 days' : "hasn't run for 2 days",
    })));
  } catch (e) { next(e); }
});

app.get('/api/jobs/:id', async (req, res, next) => {
  try {
    const job = await loadSerializedJob(req.params.id);
    if (!job) return res.status(404).json({ error: 'not_found' });
    res.json(job);
  } catch (e) { next(e); }
});

/** One job with its score, follow-up and kit summary, as the dashboard shows it. */
async function loadSerializedJob(id) {
  const p = await getDb();
  const [rows] = await p.query(
    `SELECT j.*, ${SCORE_COLS}
     FROM jobs j
     LEFT JOIN scored_jobs s ON s.job_id = j.id
     WHERE j.id = ?`,
    [id]
  );
  if (!rows.length) return null;
  const [job] = rows;
  const [kits, secret, settings, readsLinkedIn, sponsors, logos, postings, companies, resume] = await Promise.all([
    getKitSummaries([job.id]), getBookmarkletSecret(), loadSettings(), readsLinkedInPages(), sponsorsOf([job.id]), logosOf([job.company]), postingsOf([job]), companiesOf([job.company]), loadResume(pickProfile(job)).catch(() => null),
  ]);
  return serializeJob(job, {
    posting: postings.get(job.id), employer: companies.get(job.company), resume,
    kit: kits[job.id], secret, readsLinkedIn, sponsors: sponsors.get(job.id), logo: logos.get(job.company), minChars: settings['run.minDescriptionChars'],
  });
}

const VALID_STATUSES = new Set(['new', 'interested', 'applied', 'skipped', 'rejected_by_employer', 'no_answer', 'interviewing', 'offer']);

app.patch('/api/jobs/:id', async (req, res, next) => {
  try {
    const p = await getDb();
    const { applicationStatus, applicationNotes, skipReason, followUpAt, followUpNote } = req.body || {};
    if (applicationStatus !== undefined && !VALID_STATUSES.has(applicationStatus)) {
      return res.status(400).json({ error: 'invalid_status', allowed: [...VALID_STATUSES] });
    }
    // Validate the date before changing anything.
    const followUp = followUpAt !== undefined ? parseFollowUpAt(followUpAt) : undefined;
    const notes = applicationNotes === undefined ? undefined : notesOf(applicationNotes);
    const reason = skipReason === undefined ? undefined : skipReasonOf(skipReason);
    if ([applicationStatus, notes, reason, followUp, followUpNote].every((v) => v === undefined)) return res.status(400).json({ error: 'no_fields' });
    const [[known]] = await p.execute('SELECT id FROM jobs WHERE id = ?', [req.params.id]);
    if (!known) return res.status(404).json({ error: 'not_found', message: 'that job is no longer in Navlen' });
    if (notes !== undefined) await p.execute('UPDATE jobs SET application_notes = ? WHERE id = ?', [notes, req.params.id]);
    if (applicationStatus !== undefined) await changeStatus(req.params.id, applicationStatus, notes ?? null);
    if (reason !== undefined) await setSkipReason(req.params.id, reason);
    // A date sent with the change wins over the automatic reminder.
    if (followUp !== undefined) {
      await setFollowUp(req.params.id, followUp, followUpNote);
    } else if (followUpNote !== undefined) {
      await p.execute('UPDATE jobs SET follow_up_note = ? WHERE id = ? AND follow_up_at IS NOT NULL', [
        String(followUpNote ?? '').trim().slice(0, 500) || null, req.params.id,
      ]);
    }

    const job = await loadSerializedJob(req.params.id);
    if (!job) return res.status(404).json({ error: 'not_found' });
    res.json(job);
  } catch (e) { next(e); }
});

// Whether the job is still there, looked up again because you are about to apply (src/postings.js).
app.post('/api/jobs/:id/check', async (req, res, next) => {
  try {
    res.json({ changed: await checkAgain(req.params.id, { readsLinkedIn: await readsLinkedInPages() }) });
  } catch (e) { next(e); }
});

app.get('/api/funnel', async (_req, res, next) => {
  try {
    res.json(await getApplicationFunnel(funnelOpts(await loadSettings())));
  } catch (e) { next(e); }
});

// Where the job is: the streets around the middle of its city, and the time zone there.
app.get('/api/jobs/:id/place', async (req, res, next) => {
  try {
    const p = await getDb();
    const [[job]] = await p.query('SELECT location, work_mode AS workMode FROM jobs WHERE id = ?', [req.params.id]);
    if (!job) return res.status(404).json({ error: 'not_found' });
    res.json(await placeOf(job));
  } catch (e) { next(e); }
});

// A company's logo, as a feed or the company's board sent it: shown as a picture and never run as a page.
app.get('/api/logos/:key', async (req, res, next) => {
  try {
    const logo = await loadLogo(req.params.key);
    if (!logo) return res.status(404).json({ error: 'not_found' });
    res.set({
      'Content-Type': logo.type,
      'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox",
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'private, max-age=31536000, immutable', // the address changes when the logo does
    });
    res.end(logo.image);
  } catch (e) { next(e); }
});

app.get('/api/jobs/:id/timeline', async (req, res, next) => {
  try {
    const rows = await getJobTimeline(req.params.id);
    res.json(rows);
  } catch (e) { next(e); }
});

app.post('/api/inbox/sync', async (req, res, next) => {
  try {
    const days = daysOf(req.body?.days, 14);
    const result = await syncInbox({ daysBack: days }).catch(async (e) => {
      await recordInboxSync('dashboard', { ok: false, message: e.message }).catch(() => {});
      throw e;
    });
    await recordInboxSync('dashboard', result).catch(() => {});
    res.json(result);
  } catch (e) { next(e); }
});

/** How much of today's free quota is used, or null with a paid key. */
const quota = async () => (isFree() ? quotaOf(await getFreeCalls(quotaStart()), await loadSettings()) : null);

app.get('/api/quota', async (_req, res, next) => {
  try { res.json({ quota: await quota(), needsKey: needsKey() }); } catch (e) { next(e); }
});

app.get('/api/usage', async (req, res, next) => {
  try {
    const days = daysOf(req.query.days, 30);
    const data = await getApiUsage(days);
    res.json(data);
  } catch (e) { next(e); }
});

app.get('/api/source-health', async (req, res, next) => {
  try {
    const days = daysOf(req.query.days, 14);
    const rows = await getSourceHealth(days);
    res.json(rows);
  } catch (e) { next(e); }
});

app.get('/api/jobs/:id/resume.pdf', async (req, res, next) => {
  try {
    const p = await getDb();
    const [rows] = await p.query(
      `SELECT j.title, j.company, j.tags, j.description FROM jobs j WHERE j.id = ?`,
      [req.params.id]
    );
    if (!rows.length) return res.status(404).json({ error: 'not_found' });
    const row = rows[0];
    const job = {
      id: req.params.id,
      title: row.title,
      company: row.company,
      tags: parseJsonField(row.tags) ?? [],
      description: row.description || '',
    };
    const kit = await getKit(req.params.id);
    const pdf = kit?.resume
      ? await buildResumePdf({ resume: kit.resume, keywords: kit.keywords })
      : await buildResumePdf({ resume: await loadResume(pickProfile(job)), job });
    const safe = `${row.company || 'company'}-${row.title || 'resume'}`.replace(/[^A-Za-z0-9-]+/g, '_').slice(0, 80);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${safe}-resume.pdf"`);
    res.end(pdf);
  } catch (e) { next(e); }
});

app.get('/api/stats', async (_req, res, next) => {
  try {
    const p = await getDb();
    const [[totals]] = await p.query(
      `SELECT COUNT(*) AS jobs_total,
              SUM(CASE WHEN application_status = 'applied' THEN 1 ELSE 0 END) AS applied,
              SUM(CASE WHEN application_status = 'interested' THEN 1 ELSE 0 END) AS interested,
              SUM(CASE WHEN application_status = 'skipped' THEN 1 ELSE 0 END) AS skipped
       FROM jobs`
    );
    const [[scored]] = await p.query(
      `SELECT SUM(stage = 'full') AS scored_total, SUM(stage = 'quick') AS quick_total FROM scored_jobs`
    );
    res.json({
      jobsTotal: Number(totals.jobs_total),
      scoredTotal: Number(scored.scored_total ?? 0),
      quickScoredTotal: Number(scored.quick_total ?? 0),
      applied: Number(totals.applied),
      interested: Number(totals.interested),
      skipped: Number(totals.skipped),
      // Same definition as the sidebar: a full-score match, still new, and not expired.
      new: await countActionableNew(funnelOpts(await loadSettings())),
      followUpsDue: (await dueFollowUps()).length,
    });
  } catch (e) { next(e); }
});

// {pro: true} adds a second look whatever the score; {description} is the posting's text, for a job that came without it.
app.post('/api/jobs/:id/rescore', async (req, res, next) => {
  try {
    const p = await getDb();
    const [rows] = await p.query(`SELECT * FROM jobs WHERE id = ?`, [req.params.id]);
    if (!rows.length) return res.status(404).json({ error: 'not_found' });
    const r = rows[0];
    const job = {
      id: r.id, title: r.title, company: r.company, location: r.location,
      tags: parseJsonField(r.tags) ?? [], description: r.description || '',
      source: r.source, salaryMinUsd: r.salary_min_usd, salaryMaxUsd: r.salary_max_usd,
      visaSignal: r.visa_signal, workMode: r.work_mode,
    };
    if (req.body?.description) {
      await updateJobDescription(job, cleanPosting(req.body.description));
    } else if (isLinkedInJob(job) && job.description.length < THIN_CHARS && await readsLinkedInPages()) {
      const { text } = await readLinkedInJob(r.external_id).catch(() => ({}));
      if (text?.length > job.description.length) await updateJobDescription(job, text);
    }
    const calibration = await getCalibrationExamples();
    const runDate = localDateStr(); // same local date the CLI run uses
    const settings = await loadSettings();

    const flash = await scoreJob(job, { calibration });
    const runPro = !!req.body?.pro || flash.score >= settings['run.matchScore'];
    await saveScore(req.params.id, runDate, flash);
    const pro = runPro ? await scoreJob(job, { pro: true, calibration }).catch((e) => {
      if (e instanceof QuotaError) return null; // no second looks left today: the first score stands
      throw e;
    }) : null;
    // A fresh score replaces an old second look instead of hiding behind it.
    if (pro) await saveProScore(req.params.id, pro);
    else await clearProScore(req.params.id);
    res.json({ flash, pro, job: await loadSerializedJob(req.params.id) });
  } catch (e) { next(e); }
});

app.get('/api/jobs/:id/interview-prep', async (req, res, next) => {
  try {
    const existing = await getInterviewPrep(req.params.id);
    if (!existing?.prep) return res.json(null);
    res.json(redactDeep(existing));
  } catch (e) { next(e); }
});

app.post('/api/jobs/:id/interview-prep', async (req, res, next) => {
  try {
    const p = await getDb();
    const [rows] = await p.query(`SELECT * FROM jobs WHERE id = ?`, [req.params.id]);
    if (!rows.length) return res.status(404).json({ error: 'not_found' });
    const r = rows[0];
    const job = {
      id: r.id, title: r.title, company: r.company, location: r.location,
      tags: parseJsonField(r.tags) ?? [], description: r.description || '',
    };
    const prep = await generateInterviewPrep(job);
    await saveInterviewPrep(req.params.id, prep);
    res.json({ prep, generatedAt: new Date().toISOString() });
  } catch (e) { next(e); }
});

/** A job's title, company and cover letter: the kit's letter when there is one, else the score's. */
async function loadCoverLetter(id) {
  const p = await getDb();
  const [rows] = await p.query(
    `SELECT j.title, j.company, s.cover_letter, s.pro_cover_letter
     FROM jobs j LEFT JOIN scored_jobs s ON s.job_id = j.id
     WHERE j.id = ?`,
    [id]
  );
  if (!rows.length) return null;
  const row = rows[0];
  const kit = await getKit(id);
  return {
    title: row.title,
    company: row.company,
    coverLetter: redactConfidential(kit?.coverLetter || row.pro_cover_letter || row.cover_letter) || '',
  };
}

app.get('/api/jobs/:id/cover-letter.pdf', async (req, res, next) => {
  try {
    const letter = await loadCoverLetter(req.params.id);
    if (!letter) return res.status(404).json({ error: 'not_found' });
    if (!letter.coverLetter) return res.status(404).json({ error: 'no_cover_letter' });
    const pdf = await buildCoverLetterPdf({
      job: { title: letter.title, company: letter.company },
      coverLetter: letter.coverLetter,
    });
    const safe = `${letter.company || 'company'}-${letter.title || 'cover-letter'}`.replace(/[^A-Za-z0-9-]+/g, '_').slice(0, 80);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${safe}.pdf"`);
    res.end(pdf);
  } catch (e) { next(e); }
});

/** Your contact details from your resume, for the bookmarklet to fill in. */
async function readProfile() {
  const r = await loadResume();
  return {
    name: r.name,
    email: r.email,
    phone: r.phone,
    linkedin: r.linkedin ? `https://${r.linkedin}` : null,
    location: r.location,
  };
}

let currentRun = null;
let isStarting = false; // between a press of Run now and the program being there

// A run row still marked "running" long after it started belongs to a process that died
// (closed terminal, crash) and never recorded its outcome.
const RUN_PRESUMED_DEAD_MS = 2 * 60 * 60 * 1000;

app.get('/api/run-status', async (_req, res, next) => {
  try {
    const p = await getDb();
    const [[lastRun]] = await p.query(`SELECT MAX(run_at) AS last_run FROM source_health`);
    const [[today]] = await p.query(
      `SELECT COALESCE(SUM(cost_usd), 0) AS today_cost, COUNT(*) AS today_calls FROM api_usage WHERE run_date = ?`,
      [localDateStr()]
    );
    const settings = await loadSettings();
    const lastPipelineRun = await getLastPipelineRun();
    if (lastPipelineRun?.status === 'running' && !currentRun && lastPipelineRun.ageSeconds * 1000 > RUN_PRESUMED_DEAD_MS) {
      lastPipelineRun.status = 'interrupted';
      lastPipelineRun.error ??= 'the run stopped without recording a result (process closed or crashed)';
    }
    res.json({
      // A run started from the terminal counts too, so the dashboard won't start a second one.
      running: !!currentRun || isRunInProgress(lastPipelineRun),
      pid: currentRun?.pid ?? null,
      startedAt: currentRun?.startedAt ?? (isRunInProgress(lastPipelineRun) ? lastPipelineRun.startedAt : null),
      logTail: currentRun?.log?.slice(-25)
        ?? (isRunInProgress(lastPipelineRun) ? ['Run started from the terminal; its progress is shown there.'] : []),
      lastRunAt: lastRun?.last_run ?? null,
      ranToday: (await getPipelineRunsOn(localDateStr())).some((r) => r.status === 'ok' || r.status === 'partial'),
      quota: await quota(),
      todayCostUsd: Number(today.today_cost),
      todayCalls: Number(today.today_calls),
      dailyBudgetUsd: settings['run.dailyBudgetUsd'],
      fullScoreBudget: settings['run.fullScoreBudget'],
      lastPipelineRun,
    });
  } catch (e) { next(e); }
});

function isRunInProgress(run) {
  return run?.status === 'running' && run.ageSeconds * 1000 <= RUN_PRESUMED_DEAD_MS;
}

app.post('/api/run-apply', async (_req, res, next) => {
  if (currentRun || isStarting) return res.status(409).json({ error: 'already_running', message: 'a run is going already', pid: currentRun?.pid ?? null });
  isStarting = true;
  try {
    if (isRunInProgress(await getLastPipelineRun())) {
      return res.status(409).json({ error: 'already_running', message: 'a run started from the terminal is still going' });
    }
    const __dirname = dirname(fileURLToPath(import.meta.url));
    const applyPath = join(__dirname, 'apply.js');
    const cwd = join(__dirname, '..');
    const child = spawn(process.execPath, ['--env-file=.env', applyPath], {
      cwd,
      detached: false,
      env: { ...process.env, NAVLEN_TRIGGER: 'ui' },
    });
    currentRun = { pid: child.pid, startedAt: new Date().toISOString(), log: [] };
    const pushLine = (line) => {
      if (!line) return;
      currentRun.log.push(line);
      if (currentRun.log.length > 300) currentRun.log = currentRun.log.slice(-300);
    };
    child.stdout.on('data', (d) => {
      for (const line of d.toString().split('\n')) pushLine(line.trim());
    });
    child.stderr.on('data', (d) => {
      for (const line of d.toString().split('\n')) pushLine(line.trim() ? `[err] ${line.trim()}` : '');
    });
    child.on('error', (e) => { // it never started, so there is no exit either
      console.error('[run]', e);
      currentRun = null;
    });
    child.on('exit', (code) => {
      pushLine(`--- run finished (exit code ${code}) ---`);
      setTimeout(() => { if (currentRun?.pid === child.pid) currentRun = null; }, 8000);
    });
    res.json({ ok: true, pid: child.pid, startedAt: currentRun.startedAt });
  } catch (e) { next(e); } finally { isStarting = false; }
});

const wrap = (fn) => async (req, res, next) => {
  try { res.json(await fn(req, res)); } catch (e) { next(e); }
};

// --- your resume and the Gemini key: what a first start needs --------------------------------

/** The resume as it is in the file. It's yours and this is your computer, so the names under NDA show here. */
async function myResume() {
  const [mine, profile] = await Promise.all([readResume(), loadProfile({ fresh: true })]);
  return { ...mine, missing: mine.resume ? missingIn(mine.resume) : [], homeCountry: profile.homeCountry || null };
}
app.get('/api/resume', wrap(() => myResume()));
// A PDF or Word file, as it is. It's read here and not kept: what comes back is for you to check.
app.post('/api/resume/read', express.raw({ type: 'application/octet-stream', limit: '15mb' }), wrap((req) => readResumeFile(Buffer.isBuffer(req.body) ? req.body : null)));
app.put('/api/resume', wrap(async (req) => { await saveResume(req.body?.resume); return myResume(); }));
app.put('/api/gemini-key', wrap(async (req) => { await saveGeminiKey(req.body?.key); return { quota: await quota(), needsKey: needsKey() }; }));

// --- settings and runtime configuration (dashboard Settings) ----------------------------

app.get('/api/settings', wrap(() => listSettings()));
app.put('/api/settings/:key', wrap(async (req) => ({ key: req.params.key, value: await saveSetting(req.params.key, req.body?.value) })));
app.delete('/api/settings/:key', wrap(async (req) => ({ key: req.params.key, value: await resetSetting(req.params.key) })));

// needs: what .env still lacks for this source, or null. An opt-in source is only listed
// when it's on or has been used: whoever switched it on can switch it off and on again.
app.get('/api/config/sources', wrap(async () => {
  const [switches, searches] = await Promise.all([getSourceSwitches(), listSearchQueries()]);
  const isListed = (s) => !s.optIn || isSourceOn(switches, s.name) || searches.some((q) => q.source === s.name && q.lastRunAt);
  return ALL_SOURCES.filter(isListed).map((s) => ({ name: s.name, enabled: isSourceOn(switches, s.name), needs: isSourceReady(s) ? null : s.needs }));
}));
app.patch('/api/config/sources/:name', wrap(async (req) => {
  if (!ALL_SOURCES.some((s) => s.name === req.params.name)) throw new ConfigError(`unknown source "${req.params.name}"`);
  const p = await getDb();
  // Sources added in code after the seed have no row yet.
  await p.execute('INSERT IGNORE INTO sources (name) VALUES (?)', [req.params.name]);
  await setSourceEnabled(req.params.name, req.body?.enabled);
  return { name: req.params.name, enabled: !!req.body?.enabled };
}));

app.get('/api/config/searches', wrap(() => listSearchQueries()));
app.post('/api/config/searches', wrap((req) => createSearchQuery(req.body || {})));
app.patch('/api/config/searches/:id', wrap((req) => updateSearchQuery(req.params.id, req.body || {})));
app.delete('/api/config/searches/:id', wrap(async (req) => { await deleteSearchQuery(req.params.id); return { ok: true }; }));

app.get('/api/config/boards', wrap(() => listCompanyBoards()));
app.post('/api/config/boards', wrap((req) => createCompanyBoard(req.body || {})));
app.patch('/api/config/boards/:id', wrap((req) => updateCompanyBoard(req.params.id, req.body || {})));
app.delete('/api/config/boards/:id', wrap(async (req) => { await deleteCompanyBoard(req.params.id); return { ok: true }; }));

app.get('/api/config/rules', wrap(async () => ({ kinds: RULE_KINDS, rules: await listFilterRules() })));
app.post('/api/config/rules', wrap((req) => createFilterRule(req.body || {})));
app.patch('/api/config/rules/:id', wrap((req) => updateFilterRule(req.params.id, req.body || {})));
app.delete('/api/config/rules/:id', wrap(async (req) => { await deleteFilterRule(req.params.id); return { ok: true }; }));

// Which recently seen jobs a rule would match, before saving it.
app.post('/api/config/rules/test', wrap(async (req) => {
  const rule = { kind: req.body?.kind, pattern: String(req.body?.pattern ?? '').trim(), is_regex: req.body?.is_regex ? 1 : 0 };
  if (!rule.is_regex) rule.pattern = rule.pattern.toLowerCase().replace(/\s+/g, ' ');
  const err = validateRule(rule);
  if (err) throw new ConfigError(err);
  const re = compileRules([rule])[rule.kind];
  const field = RULE_KINDS[rule.kind].appliesTo === 'location' ? 'location' : 'title';
  const p = await getDb();
  const [rows] = await p.query(
    `SELECT DISTINCT ${field} AS text FROM jobs
     WHERE first_seen_at >= NOW() - INTERVAL 14 DAY AND ${field} IS NOT NULL`
  );
  const matches = rows.map((r) => r.text).filter((t) => re.test(t));
  return { field, checked: rows.length, matched: matches.length, examples: matches.slice(0, 25) };
}));

app.get('/api/config/companies', wrap(() => listCompanyFlags()));
// Body: { company, hidden?, visaSponsor?, note? }. Hiding takes the company out of the lists
// now and out of future runs, and "not a sponsor" overrules the official lists.
app.put('/api/config/companies', wrap(async (req) => {
  const flag = await setCompanyFlag(req.body?.company, req.body || {});
  if (req.body.visaSponsor !== undefined) await matchSponsors();
  return flag;
}));
app.get('/api/config/sponsor-lists', wrap(() => sponsorLists()));

// --- daily digest and schedule ----------------------------------------------------------

// The digest for a run (default: the latest), as the email's HTML.
app.get('/api/digest/preview', async (req, res, next) => {
  try {
    const { runId } = req.query;
    const run = runId ? isId(runId) && await getPipelineRun(Number(runId)) : await getLastPipelineRun();
    if (!run) return res.status(404).send('No runs yet.');
    const digest = await buildDigest(run.id);
    res.type('html').send(digest.html);
  } catch (e) { next(e); }
});

app.post('/api/digest/send', wrap(async (req) => {
  const runId = req.body?.runId;
  const run = runId ? isId(runId) && await getPipelineRun(Number(runId)) : await getLastPipelineRun();
  if (!run) throw new ConfigError('no runs yet');
  return sendDigest(run.id, { force: true });
}));

app.get('/api/digest/check', wrap(() => verifyMailer()));

app.get('/api/schedule', wrap(() => getScheduleStatus()));

// --- candidate profile and prompts (Settings → Profile, Prompts) ---------------------------

const profilePayload = (profile) => ({ profile, fields: listProfileFields(profile) });
app.get('/api/candidate-profile', wrap(async () => profilePayload(await loadProfile({ fresh: true }))));
app.put('/api/candidate-profile', wrap(async (req) => profilePayload(await saveProfile(req.body || {}))));

const promptsPayload = async () => ({ kinds: await listPrompts(), placeholders: PLACEHOLDERS });
app.get('/api/prompts', wrap(promptsPayload));
app.post('/api/prompts/:kind', wrap(async (req) => {
  const saved = await savePromptVersion(req.params.kind, req.body?.body, req.body?.note);
  return { saved, ...(await promptsPayload()) };
}));
app.post('/api/prompts/:kind/:id/activate', wrap(async (req) => {
  const activated = await activatePromptVersion(req.params.kind, Number(req.params.id));
  return { activated, ...(await promptsPayload()) };
}));
// The whole prompt a draft would produce for one job (the newest full score by default).
app.post('/api/prompts/:kind/preview', wrap(async (req) => {
  const kind = req.params.kind;
  if (!PROMPT_KINDS[kind]) throw new PromptError(`unknown prompt: ${kind}`);
  const body = validatePromptBody(kind, req.body?.body);
  const p = await getDb();
  let id = Number(req.body?.jobId) || null;
  if (!id) {
    const [[latest]] = await p.query("SELECT job_id FROM scored_jobs WHERE stage = 'full' ORDER BY scored_at DESC LIMIT 1");
    id = latest?.job_id ?? null;
  }
  const job = id ? await loadJobForAi(id) : null;
  if (!job) throw new PromptError('no scored job to preview with yet');
  const kit = kind === 'tailor' ? await currentKit(job) : null;
  const prompt = await previewPrompt(kind, body, job, {
    calibration: kind === 'tailor' ? null : await getCalibrationExamples(),
    keywords: kit?.keywords ?? [],
    newLetter: kit?.letterIsOld,
  });
  return { prompt, chars: prompt.length, job: { id: job.id, title: job.title, company: job.company } };
}));

// --- application kits ---------------------------------------------------------------------

async function kitPayload(job) {
  const [k, base, kept] = await Promise.all([currentKit(job), loadResume(pickProfile(job)), keptLines(job.id)]);
  return {
    ...k,
    coverage: computeCoverage(k.keywords, k.resume),
    // What you need to back it up: your own resume, what differs from it, and what you've decided on.
    own: redactDeep(resumeForPrompt(base)), reworded: compareResume(base, k.resume), notYours: skillsNotYours(k.coverLetter, base, job.company), kept,
    job: { id: job.id, title: job.title, company: job.company },
  };
}

async function requireJob(id) {
  const job = await loadJobForAi(id);
  if (!job) throw new KitError(`no job ${id}`);
  return job;
}

app.get('/api/jobs/:id/kit', wrap(async (req) => {
  const job = await requireJob(req.params.id);
  return kitPayload(job);
}));
app.put('/api/jobs/:id/kit', wrap(async (req) => {
  const job = await requireJob(req.params.id);
  const base = await loadResume(pickProfile(job));
  const body = req.body || {};
  await saveKit(job.id, {
    coverLetter: String(body.coverLetter ?? '').slice(0, 20000),
    resume: cleanKitResume(body.resume, base),
    keywords: cleanKeywords(body.keywords),
  });
  return kitPayload(job);
}));
app.delete('/api/jobs/:id/kit', wrap(async (req) => {
  const job = await requireJob(req.params.id);
  await deleteKit(job.id);
  return kitPayload(job);
}));
// A marked line you looked at: keep it as it is, or ask about it again.
app.post('/api/jobs/:id/kit/kept', wrap(async (req) => {
  const job = await requireJob(req.params.id);
  await keepLine(job.id, req.body?.line, req.body?.keep !== false);
  return { kept: await keptLines(job.id) };
}));
// Rewrite the resume for this posting with AI. The keywords are kept, and so is the cover letter,
// unless it is from before your profile last changed. An empty body builds a kit from the score (the
// dashboard's "Write the application").
app.post('/api/jobs/:id/kit/tailor', wrap(async (req) => {
  const job = await requireJob(req.params.id);
  await buildKit(job.id, {
    keywords: req.body?.keywords != null ? cleanKeywords(req.body.keywords) : undefined,
    coverLetter: req.body?.coverLetter ?? undefined,
  });
  return kitPayload(job);
}));
// Keyword coverage for an unsaved edit; the kit editor calls it as you type.
app.post('/api/kit/coverage', wrap(async (req) => computeCoverage(cleanKeywords(req.body?.keywords), req.body?.resume)));

// --- tracker: map, list, follow-ups, contacts ----------------------------------------------

app.get('/api/pipeline', wrap(async () => listPipeline(await loadSettings())));
app.get('/api/search', wrap((req) => listJobs(req.query)));
app.get('/api/learn-next', wrap(async () => learnNext(await loadSettings())));
app.get('/api/activity', wrap(() => listActivity()));
app.get('/api/follow-ups', wrap(() => dueFollowUps()));
app.get('/api/jobs/:id/contacts', wrap((req) => listContacts(req.params.id)));
app.post('/api/jobs/:id/contacts', wrap(async (req) => {
  await requireJob(req.params.id);
  return addContact(req.params.id, req.body || {});
}));
app.patch('/api/contacts/:id', wrap((req) => updateContact(req.params.id, req.body || {})));
app.delete('/api/contacts/:id', wrap(async (req) => { await deleteContact(req.params.id); return { ok: true }; }));

app.use((err, _req, res, _next) => {
  if (err instanceof SettingError || err instanceof ConfigError || err instanceof ProfileError
    || err instanceof PromptError || err instanceof KitError || err instanceof TrackerError || err instanceof ResumeError || err instanceof KeyError) {
    return res.status(400).json({ error: 'invalid', message: err.message });
  }
  // A body that can't be read, or is too large.
  if (err.expose && err.status >= 400 && err.status < 500) return res.status(err.status).json({ error: 'bad_request', message: err.message });
  if (err instanceof QuotaError) return res.status(429).json({ error: 'quota_used_up', message: err.message });
  const trouble = databaseTrouble(err);
  if (trouble) return res.status(503).json({ error: 'no_database', message: trouble });
  console.error('[api error]', err);
  res.status(500).json({ error: 'server_error', message: err.message });
});

// 127.0.0.1 only: other devices on the network can't reach the API.
const server = app.listen(PORT, '127.0.0.1', () => {
  console.log(`api listening on http://127.0.0.1:${PORT}`);
});

const shutdown = async () => {
  console.log('shutting down…');
  server.close();
  await closeDb();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

function serializeJob(r, { kit, secret, readsLinkedIn, sponsors, posting, employer, logo, minChars, resume }) {
  const { url, site, others, ...standing } = posting;
  return {
    id: r.id,
    source: r.source,
    externalId: r.external_id,
    title: r.title,
    company: r.company,
    logo: logo ?? null,
    location: r.location,
    url,
    tags: parseJsonField(r.tags) ?? [],
    description: r.description,
    // Too short for a full score: that waits until you paste the posting's text.
    needsText: r.stage !== 'full' && (r.description?.length ?? 0) < minChars && !(readsLinkedIn && isLinkedInJob(r)),
    postedAt: r.posted_at,
    firstSeenAt: r.first_seen_at,
    postedOn: site,
    alsoSeenOn: others,
    // Whether the job is still there, and what its postings say (src/postings.js).
    posting: standing,
    // Whether the company hires where you live, and what shows that it exists (src/employers.js).
    employer: employer ?? null,
    applicationStatus: r.application_status ?? 'new',
    applicationNotes: r.application_notes ?? null,
    skipReason: r.skip_reason ?? null,
    statusUpdatedAt: r.status_updated_at ?? null,
    pay: payOf(r),
    visaSignal: r.visa_signal ?? 'unknown',
    // What the official sponsor lists say about the employer, where that matters (src/sponsors.js).
    sponsors: answersFor(sponsors, { visaOutlook: r.visa_outlook, visaSignal: r.visa_signal }),
    workMode: r.work_mode ?? 'unknown',
    score: r.pro_score ?? r.score,
    flashScore: r.score,
    proScore: r.pro_score ?? null,
    // Redacted on the way out too, so text generated before the NDA fix can't be copied
    // into an application from the dashboard.
    reasoning: redactConfidential(r.pro_reasoning ?? r.reasoning),
    coverLetter: redactConfidential(r.pro_cover_letter ?? r.cover_letter),
    atsBullets: redactDeep(parseJsonField(r.pro_ats_bullets) ?? parseJsonField(r.ats_bullets) ?? []),
    // The structured breakdown (Pro's when there is one); null for scores made before it existed. What you lack
    // is read again, because your resume may have changed since the score.
    analysis: settleGaps(redactDeep(parseJsonField(r.pro_analysis) ?? parseJsonField(r.analysis) ?? null), r, resume),
    promptVersionId: r.pro_prompt_version_id ?? r.prompt_version_id ?? null,
    quickPromptVersionId: r.quick_prompt_version_id ?? null,
    followUpAt: r.follow_up_at ?? null,
    followUpNote: r.follow_up_note ?? null,
    kit: kit ?? null,
    // Goes into the dashboard's bookmarklet link, so the bookmarklet can read this one job.
    bookmarkletKey: bookmarkletKey(secret, r.id),
    stage: r.stage ?? null,
    quickScore: r.quick_score ?? null,
    quickReason: redactConfidential(r.quick_reason ?? null),
    scoredAt: r.scored_at,
    proScoredAt: r.pro_scored_at ?? null,
    runDate: toDateStr(r.run_date),
  };
}

function parseJsonField(v) {
  if (v == null) return null;
  if (typeof v === 'object') return v;
  try { return JSON.parse(v); } catch { return null; }
}

function toDateStr(d) {
  if (!d) return null;
  if (typeof d === 'string') return d.slice(0, 10);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
