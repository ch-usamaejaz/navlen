// Application kits: per job, a tailored resume (same shape as resume.json), the cover letter
// and the posting's keywords, all editable in the dashboard. Keyword coverage is computed
// here, without AI, so it updates as the resume is edited.
import { createHash } from 'node:crypto';
import { getDb } from './db.js';
import { redactConfidential, redactDeep } from './confidential.js';
import { resumeForPrompt } from './candidate.js';
import { loadResume, pickProfile } from './profiles.js';
import { keywordPattern } from './words.js';

export class KitError extends Error {}

export { keywordPattern };

/** All the text an applicant tracking system reads from the resume. */
export function resumeText(resume) {
  if (!resume) return '';
  const parts = [resume.summary || ''];
  for (const items of Object.values(resume.skills || {})) if (Array.isArray(items)) parts.push(items.join(', '));
  for (const e of [].concat(resume.experience ?? [])) if (e) parts.push(e.title || '', ...[].concat(e.highlights ?? []));
  for (const c of [].concat(resume.certifications ?? [])) parts.push(c?.name || '');
  return parts.join('\n');
}

export function computeCoverage(keywords, resume) {
  const text = resumeText(resume);
  const covered = [];
  const missing = [];
  for (const k of keywords || []) {
    const re = keywordPattern(k);
    if (!re) continue;
    (re.test(text) ? covered : missing).push(k);
  }
  const total = covered.length + missing.length;
  return { percent: total ? Math.round((covered.length / total) * 100) : null, covered, missing, total };
}

export function cleanKeywords(raw) {
  const list = Array.isArray(raw) ? raw : String(raw ?? '').split(/[,\n]/);
  const out = [];
  const seen = new Set();
  for (const k of list) {
    const v = String(k ?? '').replace(/\s+/g, ' ').trim();
    if (!v || v.length > 60 || seen.has(v.toLowerCase())) continue;
    seen.add(v.toLowerCase());
    out.push(v);
    if (out.length >= 40) break;
  }
  return out;
}

const cleanLines = (list, max, maxLen) => (Array.isArray(list) ? list : [])
  .map((s) => String(s ?? '').replace(/\s+/g, ' ').trim())
  .filter(Boolean)
  .slice(0, max)
  .map((s) => s.slice(0, maxLen));

/**
 * Merge the model's tailoring into the base resume. The model may rewrite the summary and
 * the highlights, and reorder skills, but never add a skill or touch titles, employers,
 * dates, education or contact details.
 */
export function mergeTailored(base, tailored) {
  const doc = resumeForPrompt(base);
  const t = tailored || {};
  const summary = String(t.summary ?? '').trim().slice(0, 1200) || doc.summary;

  const proposed = new Map();
  for (const c of Array.isArray(t.skills) ? t.skills : []) {
    proposed.set(String(c?.category ?? '').trim().toLowerCase(), Array.isArray(c?.items) ? c.items : []);
  }
  const reorder = (items, wanted) => {
    const byKey = new Map(items.map((s) => [String(s).toLowerCase(), s]));
    const first = [];
    for (const w of wanted || []) {
      const hit = byKey.get(String(w ?? '').trim().toLowerCase());
      if (hit && !first.includes(hit)) first.push(hit);
    }
    return [...first, ...items.filter((s) => !first.includes(s))];
  };
  const baseCats = Object.keys(doc.skills || {});
  const catOrder = [
    ...[...proposed.keys()].map((k) => baseCats.find((c) => c.toLowerCase() === k)).filter(Boolean),
    ...baseCats,
  ].filter((c, i, all) => all.indexOf(c) === i);
  const skills = {};
  for (const cat of catOrder) {
    const items = doc.skills[cat];
    skills[cat] = Array.isArray(items) ? reorder(items, proposed.get(cat.toLowerCase())) : items;
  }

  const rewritten = new Map();
  for (const e of Array.isArray(t.experience) ? t.experience : []) {
    const i = Number(e?.index);
    const highlights = cleanLines(e?.highlights, 6, 400);
    if (Number.isInteger(i) && highlights.length) rewritten.set(i, highlights);
  }
  const experience = (doc.experience || []).map((e, i) => ({ ...e, highlights: rewritten.get(i) ?? e.highlights }));

  return redactDeep({ ...doc, summary, skills, experience });
}

/**
 * A resume edited in the dashboard. Contact details, titles, employers, dates, education
 * and certifications always come from the base resume; the rest is the user's text.
 */
export function cleanKitResume(input, base) {
  const doc = resumeForPrompt(base);
  if (!input || typeof input !== 'object') return doc;
  const skills = {};
  const inSkills = input.skills && typeof input.skills === 'object' ? input.skills : doc.skills;
  for (const [cat, items] of Object.entries(inSkills || {})) {
    const name = String(cat).trim().slice(0, 40);
    if (!name) continue;
    skills[name] = cleanLines(Array.isArray(items) ? items : String(items ?? '').split(','), 40, 80);
  }
  const inExp = Array.isArray(input.experience) ? input.experience : [];
  const experience = (doc.experience || []).map((e, i) => ({
    ...e,
    highlights: inExp[i] ? cleanLines(inExp[i].highlights, 10, 600) : e.highlights,
  }));
  return redactDeep({
    ...doc,
    summary: String(input.summary ?? doc.summary ?? '').trim().slice(0, 2000),
    skills,
    experience,
  });
}

function parseJson(v) {
  if (v == null) return null;
  if (typeof v === 'object') return v;
  try { return JSON.parse(v); } catch { return null; }
}

// MySQL's JSON type sorts object keys, which would scramble the skill categories, so their
// order is stored next to them.
function withSkillOrder(resume) {
  return resume ? { ...resume, skillOrder: Object.keys(resume.skills || {}) } : resume;
}

function restoreSkillOrder(stored) {
  if (!stored) return stored;
  const { skillOrder, ...resume } = stored;
  if (Array.isArray(skillOrder) && resume.skills) {
    const ordered = {};
    for (const k of skillOrder) if (k in resume.skills) ordered[k] = resume.skills[k];
    for (const [k, v] of Object.entries(resume.skills)) if (!(k in ordered)) ordered[k] = v;
    resume.skills = ordered;
  }
  return resume;
}

function rowToKit(r) {
  return {
    exists: true,
    coverLetter: redactConfidential(r.cover_letter || ''),
    resume: redactDeep(restoreSkillOrder(parseJson(r.resume))),
    keywords: parseJson(r.keywords) || [],
    tailoredBy: r.tailored_by,
    tailoredAt: r.tailored_at,
    promptVersionId: r.prompt_version_id,
    updatedAt: r.updated_at,
  };
}

/**
 * Whether a score's letter is from before your profile last changed, so it can't follow the
 * writing rules you have now. It counts from when it was last written: with the score, or after it.
 */
export function isLetterOld(s) {
  const scored = s?.pro_cover_letter ? s.pro_scored_at : s?.cover_letter ? s.scored_at : null;
  return !!scored && Math.max(scored, s.letter_written_at) < s.profile_changed_at;
}

/** The kit to start from when none is saved: the base resume, the score's cover letter and keywords. */
async function kitDraft(job) {
  const p = await getDb();
  const [[s]] = await p.query(
    `SELECT cover_letter, pro_cover_letter, scored_at, pro_scored_at, letter_written_at, analysis, pro_analysis,
            (SELECT updated_at FROM candidate_profile WHERE id = 1) AS profile_changed_at
     FROM scored_jobs WHERE job_id = ?`, [job.id]
  );
  const analysis = parseJson(s?.pro_analysis) ?? parseJson(s?.analysis);
  return {
    exists: false,
    coverLetter: redactConfidential(s?.pro_cover_letter || s?.cover_letter || ''),
    letterIsOld: isLetterOld(s),
    resume: resumeForPrompt(await loadResume(pickProfile(job))),
    keywords: analysis?.keywords ?? [],
    tailoredBy: null,
    tailoredAt: null,
    updatedAt: null,
  };
}

export async function getKit(jobId) {
  const p = await getDb();
  const [rows] = await p.query('SELECT * FROM application_kits WHERE job_id = ?', [jobId]);
  return rows.length ? rowToKit(rows[0]) : null;
}

/** Whether writing an application replaces this letter: an old one, still as the AI wrote it. */
export const replacesLetter = (letter, kit) => kit.letterIsOld && letter === kit.coverLetter;

/** A job's kit as it stands: the saved one, or the draft it would start from. */
export async function currentKit(job) {
  const [draft, kit] = await Promise.all([kitDraft(job), getKit(job.id)]);
  // A letter that is no longer the score's is yours, however old it is.
  return kit ? { ...kit, letterIsOld: replacesLetter(kit.coverLetter, draft) } : draft;
}

/** Kit summaries for a list of jobs: { jobId: { percent, updatedAt, tailoredAt } }. */
export async function getKitSummaries(jobIds) {
  if (!jobIds.length) return {};
  const p = await getDb();
  const [rows] = await p.query(
    `SELECT job_id, resume, keywords, tailored_at, updated_at FROM application_kits WHERE job_id IN (${jobIds.map(() => '?').join(',')})`,
    jobIds
  );
  const out = {};
  for (const r of rows) {
    const cov = computeCoverage(parseJson(r.keywords) || [], parseJson(r.resume));
    out[r.job_id] = { percent: cov.percent, tailoredAt: r.tailored_at, updatedAt: r.updated_at };
  }
  return out;
}

export async function saveKit(jobId, { coverLetter, resume, keywords, tailoredBy, promptVersionId, tailored = false }) {
  const p = await getDb();
  await p.execute(
    `INSERT INTO application_kits (job_id, cover_letter, resume, keywords, tailored_by, prompt_version_id, tailored_at)
     VALUES (:job_id, :cover_letter, CAST(:resume AS JSON), CAST(:keywords AS JSON), :tailored_by, :prompt_version_id, IF(:tailored, NOW(), NULL))
     ON DUPLICATE KEY UPDATE
       cover_letter = VALUES(cover_letter), resume = VALUES(resume), keywords = VALUES(keywords),
       tailored_by = IF(:tailored, VALUES(tailored_by), tailored_by),
       prompt_version_id = IF(:tailored, VALUES(prompt_version_id), prompt_version_id),
       tailored_at = IF(:tailored, NOW(), tailored_at)`,
    {
      job_id: jobId,
      cover_letter: redactConfidential(coverLetter ?? ''),
      resume: JSON.stringify(withSkillOrder(redactDeep(resume))),
      keywords: JSON.stringify(cleanKeywords(keywords)),
      tailored_by: tailoredBy ?? null,
      prompt_version_id: promptVersionId ?? null,
      tailored: tailored ? 1 : 0,
    }
  );
}

export async function deleteKit(jobId) {
  const p = await getDb();
  await p.execute('DELETE FROM application_kits WHERE job_id = ?', [jobId]);
}

const hashOf = (line) => createHash('sha256').update(line).digest('hex');
const cleanLine = (line) => String(line ?? '').replace(/\s+/g, ' ').trim().slice(0, 4000);

/** The sentences and resume lines of a job's application that you looked at and kept. */
export async function keptLines(jobId) {
  const p = await getDb();
  const [rows] = await p.query('SELECT line FROM kept_lines WHERE job_id = ? ORDER BY kept_at, line_hash', [jobId]);
  return rows.map((r) => r.line);
}

/** Keep a line as it is, or with `keep` false ask about it again. */
export async function keepLine(jobId, text, keep = true) {
  const line = cleanLine(text);
  if (!line) throw new KitError('there is no line to keep');
  const p = await getDb();
  if (keep) await p.execute('INSERT IGNORE INTO kept_lines (job_id, line_hash, line) VALUES (?, ?, ?)', [jobId, hashOf(line), line]);
  else await p.execute('DELETE FROM kept_lines WHERE job_id = ? AND line_hash = ?', [jobId, hashOf(line)]);
}
