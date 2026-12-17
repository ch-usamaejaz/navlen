// Your resume as it's kept: resume.json, beside the code. The dashboard shows it, changes it and fills it
// from a file you upload; you can also change it in any editor.
import { readFile, rename, stat, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { localDateStr } from './dates.js';
import { ResumeError } from './resume-file.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
/** RESUME_FILE, when set, is used instead: npm run demo points it at its made-up resume. */
const pathOf = () => (process.env.RESUME_FILE ? resolve(process.env.RESUME_FILE) : join(root, 'resume.json'));

const text = (v, max = 300) => (typeof v === 'string' || typeof v === 'number' ? String(v) : '').replace(/\s+/g, ' ').trim().slice(0, max);
const texts = (v, max, length) => [...new Set((Array.isArray(v) ? v : []).map((x) => text(x, length)).filter(Boolean))].slice(0, max);
const rows = (v, max) => (Array.isArray(v) ? v : []).filter((x) => x && typeof x === 'object').slice(0, max);

/** A resume with only what belongs in one, tidied. What else the file holds stays, like your preferences. */
export function cleanResume(input, saved = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new ResumeError('That is not a resume.');
  const skills = Object.entries(input.skills && typeof input.skills === 'object' ? input.skills : {})
    .map(([name, items]) => [text(name, 60), texts(items, 80, 80)]).filter(([name, items]) => name && items.length);
  return {
    ...saved,
    name: text(input.name, 120),
    email: text(input.email, 200),
    phone: text(input.phone, 40),
    linkedin: text(input.linkedin, 200).replace(/^https?:\/\//i, '').replace(/^www\./i, '').replace(/\/$/, ''),
    location: text(input.location, 120),
    yearsOfExperience: Math.min(70, Math.max(0, Math.round(Number(input.yearsOfExperience)) || 0)),
    summary: text(input.summary, 3000),
    ...(saved.skillOrder ? { skillOrder: skills.map(([name]) => name) } : {}),
    skills: Object.fromEntries(skills.slice(0, 20)),
    experience: rows(input.experience, 40).map((e) => ({
      ...e, title: text(e.title), company: text(e.company), from: text(e.from, 40), to: text(e.to, 40), keywords: texts(e.keywords, 40, 80), highlights: texts(e.highlights, 30, 1000),
    })).filter((e) => e.title || e.company || e.highlights.length),
    education: rows(input.education, 20).map((e) => ({ ...e, degree: text(e.degree), institution: text(e.institution), years: text(e.years, 60), note: text(e.note, 500) }))
      .filter((e) => e.degree || e.institution),
    certifications: rows(input.certifications, 60).map((c) => ({ ...c, name: text(c.name), issuer: text(c.issuer), date: text(c.date, 40), credentialId: text(c.credentialId, 80) }))
      .filter((c) => c.name),
  };
}

/** What a resume still needs before Navlen can work with it, as the words of a sentence. */
export function missingIn(resume) {
  const jobs = resume.experience ?? [];
  const nameOf = (e, i) => e.title || e.company || `job ${i + 1}`;
  return [
    !resume.name && 'your name',
    !/^\S+@\S+\.\S+$/.test(resume.email ?? '') && 'your email address',
    !resume.summary && 'a summary',
    !Object.values(resume.skills ?? {}).flat().length && 'your skills',
    !jobs.length && 'at least one job',
    ...jobs.flatMap((e, i) => [!e.title && `a title for ${nameOf(e, i)}`, !e.company && `an employer for ${nameOf(e, i)}`, !e.from && `a start date for ${nameOf(e, i)}`]),
  ].filter(Boolean);
}

export const listOf = (items) => (items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`);

/** The example that comes with Navlen isn't anybody's resume, except in the demo. */
export const isExample = (resume) => resume?.email === 'sam.rivera@example.com' && !process.env.NAVLEN_DEMO;

/**
 * The resume as it is in the file, with the names the prompts and papers never get to see: { resume, file,
 * changedAt }. `resume` is null when there is none yet.
 */
export async function readResume() {
  const path = pathOf();
  const file = basename(path);
  if (!existsSync(path)) return { resume: null, file, changedAt: null };
  let resume;
  try { resume = JSON.parse(await readFile(path, 'utf8')); } catch (e) { throw new ResumeError(`${file} isn't valid JSON: ${e.message}`); }
  return { resume: isExample(resume) ? null : resume, file, changedAt: (await stat(path)).mtime };
}

/** Save it. The first time in a day, the file as it was is kept beside it. */
export async function saveResume(input) {
  if (process.env.NAVLEN_DEMO) throw new ResumeError("The demo keeps its made-up resume. In your own Navlen this saves it.");
  const path = pathOf();
  const saved = (await readResume().catch(() => null))?.resume;
  const resume = cleanResume(input, saved ?? {});
  const missing = missingIn(resume);
  if (missing.length) throw new ResumeError(`Your resume still needs ${listOf(missing.slice(0, 3))}.`);
  if (existsSync(path)) {
    const before = path.replace(/(\.json)?$/i, `.before-${localDateStr()}.json`);
    if (!existsSync(before)) await writeFile(before, await readFile(path));
  }
  const fresh = path.replace(/(\.json)?$/i, '.new.json'); // a full disk must not cost you the old one
  await writeFile(fresh, `${JSON.stringify(resume, null, 2)}\n`);
  await rename(fresh, path);
  return readResume();
}
