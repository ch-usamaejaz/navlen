// The daily digest: one email after the scheduled run with the applications it wrote, the other
// matches and the follow-ups that are due. digest-email.js lays it out; it goes through the Gmail
// account in .env (GMAIL_USER + GMAIL_APP_PASSWORD, the same app password the inbox sync uses).
import nodemailer from 'nodemailer';
import { getDb, getPipelineRun, markDigestSent, getSpendOn, waitingJobSql, NOT_GONE_SQL, NOT_HIDDEN_SQL } from './db.js';
import { gmailReady } from './gmail.js';
import { loadSettings } from './settings.js';
import { isFree } from './plan.js';
import { redactConfidential } from './confidential.js';
import { AUTO_FOLLOW_UP_NOTE, autoKitsForRun, dueFollowUps } from './tracker.js';
import { countWithoutText } from './cards.js';
import { analysisSummaryLine } from './analysis.js';
import { payOf } from './salary.js';
import { answersFor, sponsorsOf } from './sponsors.js';
import { postingsOf } from './postings.js';
import { digestEmail } from './digest-email.js';

const parseJson = (v) => {
  if (v == null || typeof v === 'object') return v ?? null;
  try { return JSON.parse(v); } catch { return null; }
};

export function digestRecipient(settings) {
  return settings['digest.to'] || process.env.GMAIL_USER || '';
}

/** Full-score matches from one run date: still new, not hidden, capped per company. */
async function getDigestJobs(runDate, { matchScore, perCompany, limit }) {
  const p = await getDb();
  const [rows] = await p.query(
    `SELECT * FROM (
       SELECT j.id, j.title, j.company, j.location, j.url, j.source, j.external_id, j.not_on_own_site, j.work_mode, j.visa_signal,
              j.salary_min_usd, j.salary_max_usd, j.salary_currency,
              COALESCE(s.pro_score, s.score) AS score,
              COALESCE(s.pro_reasoning, s.reasoning) AS reasoning,
              s.analysis, s.pro_analysis,
              ROW_NUMBER() OVER (
                PARTITION BY COALESCE(NULLIF(LOWER(TRIM(j.company)), ''), CONCAT('_solo_', j.id))
                ORDER BY COALESCE(s.pro_score, s.score) DESC
              ) AS rn
       FROM scored_jobs s JOIN jobs j ON j.id = s.job_id
       WHERE s.run_date = ? AND s.stage = 'full' AND COALESCE(s.pro_score, s.score) >= ?
         AND j.application_status = 'new' AND j.filter_status <> 'rejected' AND ${NOT_GONE_SQL} AND ${NOT_HIDDEN_SQL}
     ) ranked
     WHERE rn <= ?
     ORDER BY score DESC
     LIMIT ?`,
    [runDate, matchScore, perCompany, limit]
  );
  return rows;
}

/** Quick-scored jobs that look like matches and have the text for a full score, but are still waiting for one. */
async function countWaiting({ matchScore, maxAgeDays, minChars }) {
  const p = await getDb();
  const [[row]] = await p.query(
    `SELECT COUNT(*) AS n FROM scored_jobs s JOIN jobs j ON j.id = s.job_id
     WHERE s.stage = 'quick' AND s.quick_score >= ? AND j.application_status = 'new'
       AND j.filter_status <> 'rejected' AND CHAR_LENGTH(COALESCE(j.description, '')) >= ?
       AND ${waitingJobSql(maxAgeDays)} AND ${NOT_GONE_SQL} AND ${NOT_HIDDEN_SQL}`,
    [matchScore, minChars]
  );
  return Number(row.n);
}

const toJob = (r, posting) => ({
  id: r.id, title: r.title, company: r.company, location: r.location, workMode: r.work_mode, url: posting.url,
  pay: payOf(r), score: Number(r.score ?? 0), posting: posting.short,
});

/** One run's digest: { run, kits, jobs, followUps, waiting, withoutText, spend, subject, html, text }. spend is null on the free plan. */
export async function buildDigest(runId) {
  const settings = await loadSettings();
  const run = await getPipelineRun(runId);
  if (!run) throw new Error(`run ${runId} not found`);
  const matchScore = settings['run.matchScore'];
  // The applications this run wrote lead the email; those jobs aren't repeated among the matches.
  const written = await autoKitsForRun(run.id);
  const theirs = await postingsOf(written);
  const kits = written.map((r) => toJob(r, theirs.get(r.id)));
  const kitIds = new Set(kits.map((k) => k.id));
  const matches = (await getDigestJobs(run.runDate, {
    matchScore,
    perCompany: settings['run.maxPerCompany'],
    limit: settings['digest.maxJobs'],
  })).filter((r) => !kitIds.has(r.id));
  const [sponsors, postings] = await Promise.all([sponsorsOf(matches.map((r) => r.id)), postingsOf(matches)]);
  const jobs = matches.map((r) => {
    const analysis = parseJson(r.pro_analysis) ?? parseJson(r.analysis);
    const [sponsor] = answersFor(sponsors.get(r.id), { visaOutlook: analysis?.visaOutlook, visaSignal: r.visa_signal });
    return {
      ...toJob(r, postings.get(r.id)),
      reasoning: redactConfidential(r.reasoning || ''),
      breakdown: redactConfidential(analysisSummaryLine(analysis, sponsor?.short, postings.get(r.id).short)),
    };
  });
  const digest = {
    run, kits, jobs,
    // The note of a reminder Navlen set by itself says nothing new.
    followUps: (await dueFollowUps()).map((f) => (f.followUpNote === AUTO_FOLLOW_UP_NOTE ? { ...f, followUpNote: null } : f)),
    waiting: await countWaiting({ matchScore, maxAgeDays: settings['run.maxJobAgeDays'], minChars: settings['run.minDescriptionChars'] }),
    withoutText: await countWithoutText(settings),
    spend: isFree() ? null : await getSpendOn(run.runDate),
  };
  return { ...digest, ...digestEmail({ ...digest, matchScore, base: settings['app.dashboardUrl'] }) };
}

/** Why a digest stays unsent, or null when it should go out: once per run, and only with news. */
export function reasonNotToSend({ run, kits, jobs, followUps }, { enabled }) {
  if (!enabled) return 'the digest is turned off in Settings';
  if (run.digestSentAt) return 'already sent for this run';
  if (!kits.length && !jobs.length && !followUps.length && run.status !== 'failed') return 'no new applications, matches or follow-ups';
  return null;
}

function getTransport() {
  if (!gmailReady()) throw new Error('GMAIL_USER and GMAIL_APP_PASSWORD must be set in .env to send the digest');
  return nodemailer.createTransport({
    host: 'smtp.gmail.com', port: 465, secure: true, auth: { user: process.env.GMAIL_USER, pass: process.env.GMAIL_APP_PASSWORD },
  });
}

/** A few plain lines to yourself, for when the database is out of reach and with it the settings and the digest. */
export const sendNote = ({ subject, text }) => getTransport().sendMail({
  from: `Navlen <${process.env.GMAIL_USER}>`, to: process.env.GMAIL_USER, subject, text,
});

/** Logs in to Gmail's SMTP server without sending anything. */
export async function verifyMailer() {
  try {
    await getTransport().verify();
    return { ok: true, from: process.env.GMAIL_USER, to: digestRecipient(await loadSettings()) };
  } catch (e) {
    return { ok: false, error: e.message };
  }
}

/** Email the digest for a run. force sends it even when reasonNotToSend() would hold it back. */
export async function sendDigest(runId, { force = false } = {}) {
  const settings = await loadSettings();
  const digest = await buildDigest(runId);
  const { run, jobs, subject, html, text } = digest;
  const reason = force ? null : reasonNotToSend(digest, { enabled: settings['digest.enabled'] });
  if (reason) return { sent: false, reason };
  const to = digestRecipient(settings);
  if (!to) throw new Error('no recipient: set "Send the digest to" in Settings or GMAIL_USER in .env');
  const info = await getTransport().sendMail({
    from: `Navlen <${process.env.GMAIL_USER}>`,
    to,
    subject,
    text,
    html,
  });
  await markDigestSent(run.id);
  return { sent: true, to, subject, matches: jobs.length, messageId: info.messageId };
}
