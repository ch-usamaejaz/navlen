// Why you skipped a job, and what the AI makes of it. A reason counts for jobs with the same problem only:
// skipping one over its pay says nothing about the work. A skip without a reason isn't passed on.
import { payOf, payText } from './salary.js';
import { getDb } from './db.js';

/** What each reason tells the AI about a job. One that had closed says nothing about what you like. */
const SAYS = {
  work: () => 'not the kind of work they want',
  skills: (job) => `it needs skills they lack${inBrackets((job.missing ?? []).slice(0, 5))}`,
  place: (job) => `its location or visa${inBrackets([job.location, job.work_mode === 'unknown' ? '' : job.work_mode])}`,
  pay: (job) => `its pay${inBrackets([payText(payOf(job))])}`,
  closed: null,
};
export const SKIP_REASONS = Object.keys(SAYS);

const inBrackets = (parts) => {
  const said = parts.filter(Boolean).join(', ');
  return said && ` (${said})`;
};

/** Note why these jobs were skipped, or null for no reason. One that isn't skipped (any more) is left alone. */
export async function setSkipReason(jobIds, reason) {
  const p = await getDb();
  await p.query("UPDATE jobs SET skip_reason = ? WHERE id IN (?) AND application_status = 'skipped'", [reason, [].concat(jobIds)]);
}

const oneLine = (s) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, 120);

/**
 * Your past decisions as a part of a prompt, or an empty text: { applied, skipped } as getCalibrationExamples()
 * has them. Where you applied is your business: without `withCompany` only the titles go.
 */
export function decisionsText({ applied = [], skipped = [] } = {}, { withCompany = false } = {}) {
  const name = (j) => `"${oneLine(j.title)}"${withCompany && j.company ? ` at ${oneLine(j.company)}` : ''}`;
  const told = skipped.filter((j) => SAYS[j.skip_reason]);
  const parts = [
    applied.length && `The candidate applied to these jobs, so similar ones should score higher:\n${applied.map((j) => `- ${name(j)}${j.score == null ? '' : ` (score ${j.score})`}`).join('\n')}`,
    told.length && `The candidate skipped these, each for the reason given. Score a job lower when the same reason holds for it, and not only because its title is similar:\n${told.map((j) => `- ${name(j)}: ${SAYS[j.skip_reason](j)}`).join('\n')}`,
  ].filter(Boolean);
  return parts.length ? `PAST DECISIONS:\n${parts.join('\n\n')}\n` : '';
}
