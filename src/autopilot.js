// Autopilot: after scoring, the run builds application kits (an AI-tailored resume plus a
// cover letter) for the best new jobs, so they arrive in "Ready to apply" without a
// click. Submitting stays with you: nothing here contacts an employer.
import { getDb, freshJobSql, NOT_GONE_SQL, NOT_HIDDEN_SQL, addApplicationEvent, loadJobForAi, saveLetter } from './db.js';
import { tailorResumeForJob } from './gemini.js';
import { QuotaError } from './genai.js';
import { currentKit, replacesLetter, saveKit, KitError } from './kit.js';
import { normalizeCompany } from './ranking.js';
import { AUTO_KIT_EVENT } from './cards.js';

/**
 * Up to `limit` jobs from candidates (best first), one per company: two kits for the same
 * company on one morning is rarely what you want. Jobs you marked interested always go first.
 */
export function choosePicks(candidates, limit) {
  const picks = [];
  const companies = new Set();
  for (const c of candidates) {
    if (picks.length >= limit) break;
    const key = normalizeCompany(c.company || '') || `job ${c.id}`;
    if (c.status !== 'interested' && companies.has(key)) continue;
    companies.add(key);
    picks.push(c);
  }
  return picks;
}

/**
 * Jobs that could get a kit: no kit yet, not applied or skipped, fully scored at minScore or
 * more (or marked interested), still fresh, and not from a hidden company.
 */
export async function kitCandidates({ minScore, expireAfterDays, limit }) {
  const p = await getDb();
  const [rows] = await p.query(
    `SELECT j.id, j.title, j.company, j.application_status AS status, COALESCE(s.pro_score, s.score) AS score
     FROM jobs j
     JOIN scored_jobs s ON s.job_id = j.id
     LEFT JOIN application_kits k ON k.job_id = j.id
     WHERE k.job_id IS NULL
       AND j.application_status IN ('new','interested')
       AND j.filter_status <> 'rejected' AND ${NOT_GONE_SQL}
       AND s.stage = 'full'
       AND (j.application_status = 'interested' OR COALESCE(s.pro_score, s.score) >= ?)
       AND (j.application_status <> 'new' OR ${freshJobSql(expireAfterDays)})
       AND ${NOT_HIDDEN_SQL}
     ORDER BY (j.application_status = 'interested') DESC, score DESC, j.first_seen_at DESC
     LIMIT ?`,
    [Number(minScore), Number(limit)]
  );
  return rows.map((r) => ({ id: r.id, title: r.title, company: r.company, status: r.status, score: Number(r.score) }));
}

/**
 * Build or rebuild a job's kit: the resume tailored by AI, with the saved cover letter and
 * keywords (or the score's, when there is no kit yet). keywords and coverLetter override
 * them, for the kit editor's unsaved edits. A letter from before your profile last changed is
 * written anew in the same AI call, unless you have edited it.
 */
export async function buildKit(jobId, { keywords, coverLetter } = {}) {
  const job = await loadJobForAi(jobId);
  if (!job) throw new KitError(`no job ${jobId}`);
  const current = await currentKit(job);
  const letter = coverLetter ?? current.coverLetter;
  const tailored = await tailorResumeForJob(job, {
    keywords: keywords ?? current.keywords,
    newLetter: replacesLetter(letter, current),
  });
  // The score gets the new letter too, so "Start over" doesn't bring the old one back.
  if (tailored.coverLetter) await saveLetter(job.id, tailored.coverLetter);
  await saveKit(job.id, {
    coverLetter: tailored.coverLetter || letter,
    resume: tailored.resume,
    keywords: tailored.keywords,
    tailoredBy: tailored.model,
    promptVersionId: tailored.promptVersionId,
    tailored: true,
  });
}

/**
 * The run's autopilot step. overBudget() is checked before each kit, and used-up free quota ends it
 * the same way. Returns { built, failed, leftForBudget, usedUp }: built and failed list
 * { id, title, company, score }, and usedUp is the message when the quota ran out.
 */
export async function runAutopilot({ settings, overBudget = async () => false, log = () => {} }) {
  const limit = Number(settings['autopilot.kitsPerRun']) || 0;
  if (!settings['autopilot.enabled'] || limit <= 0) return { built: [], failed: [], leftForBudget: 0 };
  const candidates = await kitCandidates({
    minScore: settings['autopilot.minScore'],
    expireAfterDays: settings['run.expireAfterDays'],
    limit: limit * 5,
  });
  const picks = choosePicks(candidates, limit);
  const built = [];
  const failed = [];
  for (let i = 0; i < picks.length; i++) {
    const job = picks[i];
    if (await overBudget()) return { built, failed, leftForBudget: picks.length - i };
    try {
      await buildKit(job.id);
      await addApplicationEvent(job.id, AUTO_KIT_EVENT, `Kit built automatically (score ${job.score})`).catch(() => {});
      built.push(job);
      log(`✓ [${job.score}] ${job.title} at ${job.company || 'unknown company'}`);
    } catch (e) {
      if (e instanceof QuotaError) return { built, failed, leftForBudget: picks.length - i, usedUp: e.message };
      failed.push({ ...job, error: e.message });
      log(`✗ ${job.title}: ${e.message}`);
    }
  }
  return { built, failed, leftForBudget: 0 };
}
