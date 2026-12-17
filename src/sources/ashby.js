import { fetchJson, stripHtml } from '../http.js';
import { periodNamed } from '../salary.js';
import { fetchBoards } from './collect.js';

/** boards: company_boards rows for ashby (see migrations/0003). */
export async function fetchAshby({ boards = [] } = {}) {
  return fetchBoards(boards, fetchOne);
}

async function fetchOne(board) {
  const url = `https://api.ashbyhq.com/posting-api/job-board/${board.slug}?includeCompensation=true`;
  const data = await fetchJson(url);
  const jobs = (data.jobs || []).filter((j) => j.isListed !== false);
  return jobs
    .map((j) => ({ j, description: stripHtml(j.descriptionHtml || j.descriptionPlain || '') }))
    .map(({ j, description }) => ({
      source: 'ashby',
      externalId: `${board.slug}-${j.id}`,
      title: j.title,
      company: board.company,
      location: placesOf(j),
      workMode: MODES[j.workplaceType] ?? (j.isRemote ? 'remote' : undefined),
      pay: payIn(j.compensation),
      url: j.jobUrl,
      tags: [j.department, j.team].filter(Boolean),
      description,
      postedAt: j.publishedAt,
    }));
}

const MODES = { Remote: 'remote', Hybrid: 'hybrid', OnSite: 'onsite' };

/** A job can be open in more places than its first: "London; Berlin; Remote, Spain". */
export function placesOf(j) {
  const first = j.location || j.address?.postalAddress?.addressLocality;
  const all = [first, ...(j.secondaryLocations ?? []).map((l) => l.location)].filter(Boolean);
  return [...new Set(all)].join('; ') || 'Remote';
}

/** The salary part of what a job pays, without its equity and bonus. */
export function payIn(compensation) {
  const salary = compensation?.summaryComponents?.find((c) => c.compensationType === 'Salary' && c.minValue > 0);
  return salary ? { min: salary.minValue, max: salary.maxValue, currency: salary.currencyCode, period: periodNamed(salary.interval) } : null;
}
