import { classifyRole } from '../relevance.js';

/**
 * Combine Promise.allSettled results from a source's sub-requests (endpoints, company
 * boards, search queries). Some failing is a warning; all failing is an error, so the
 * source shows up as failed in source health instead of quietly returning 0 jobs.
 */
export function collectSettled(results, labels) {
  const values = [];
  const warnings = [];
  results.forEach((r, i) => {
    if (r.status === 'fulfilled') values.push(r.value);
    else warnings.push(`${labels[i]}: ${r.reason?.message || r.reason}`);
  });
  if (!values.length && warnings.length) {
    throw new Error(`all ${warnings.length} request(s) failed; first: ${warnings[0]}`);
  }
  return { values, warnings };
}

/** Whether a job is in your line of work. What you don't do only counts in its title: a text about an app for drivers isn't a driver's job. */
export const isRelevant = (job) => classifyRole(job.title, job.tags ?? [], job.description ?? '').keep;

/**
 * Fetch every company board with fetchOne(board) → every job it has open. Returns
 * { jobs, warnings, boardResults, listings }: jobs are the ones in your line of work, listings is
 * [{ board, openings }] with all of them, which tells whether a job is still there (src/postings.js).
 * boardResults has one { id, count | error, notFound } per board, so the caller can record board
 * health. When every board fails the error carries boardResults too.
 */
export async function fetchBoards(boards, fetchOne) {
  if (!boards.length) return { jobs: [], warnings: [], boardResults: [], listings: [] };
  const results = await Promise.allSettled(boards.map(fetchOne));
  const relevant = results.map((r) => (r.status === 'fulfilled' ? r.value.filter(isRelevant) : []));
  const boardResults = boards.map((b, i) => (results[i].status === 'fulfilled'
    ? { id: b.id, count: relevant[i].length }
    : {
      id: b.id,
      error: results[i].reason?.message || String(results[i].reason),
      notFound: results[i].reason?.status === 404,
    }));
  try {
    const { warnings } = collectSettled(results, boards.map((b) => `${b.company} (${b.slug})`));
    const listings = boards.flatMap((board, i) => (results[i].status === 'fulfilled' ? [{ board, openings: results[i].value }] : []));
    return { jobs: relevant.flat(), warnings, boardResults, listings };
  } catch (err) {
    err.boardResults = boardResults;
    throw err;
  }
}
