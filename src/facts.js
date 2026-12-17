// The facts Navlen reads out of a posting without AI: what it pays, what it says about visas, and whether the
// work is remote. What the source sends as a field of its own (job.pay, job.workMode) counts before the text.
import { extractSalary } from './salary.js';
import { detectVisaSponsorship, detectWorkMode } from './visa.js';

/** Raise this when the reading changes: the next run then reads the stored jobs again. */
export const READER = 2;

/** The facts of a job as columns of the jobs table. */
export function factsOf(job) {
  const salary = extractSalary(job);
  return {
    salary_min_usd: salary?.minUsd ?? null,
    salary_max_usd: salary?.maxUsd ?? null,
    salary_currency: salary?.currency ?? null,
    salary_period: salary?.period ?? null,
    visa_signal: detectVisaSponsorship(`${job.title}\n${job.description || ''}`),
    work_mode: job.workMode ?? detectWorkMode(job.location, job.description, job.title),
    facts_reader: READER,
  };
}

/** Sites where every job is remote, whatever the posting forgets to say. */
export const REMOTE_ONLY = ['weworkremotely', 'remoteok', 'remotive', 'himalayas', 'hackernews'];
