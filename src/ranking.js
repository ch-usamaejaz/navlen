/** A company name as compared everywhere: trimmed and lowercased (company_flags.company_key). */
export function normalizeCompany(name) {
  return String(name || '').trim().toLowerCase();
}

/** Company key shared with the dashboard's per-company cap. */
export function companyKey(job) {
  return normalizeCompany(job.company) || `_solo_${job.id}`; // jobs with no company never share a slot
}

/**
 * Walk `jobs` in order and keep at most `perCompany` per company, stopping at `limit`.
 * `alreadyTaken` seeds the counts (jobs from the same company scored earlier today).
 */
export function capPerCompany(jobs, { perCompany, limit, alreadyTaken = new Map() }) {
  const counts = new Map(alreadyTaken);
  const kept = [];
  let skipped = 0;
  for (const job of jobs) {
    if (kept.length >= limit) break;
    const key = companyKey(job);
    const n = counts.get(key) || 0;
    if (n >= perCompany) {
      skipped += 1;
      continue;
    }
    counts.set(key, n + 1);
    kept.push(job);
  }
  return { kept, skipped };
}
