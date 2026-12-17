import { fetchJson, stripHtml } from '../http.js';
import { periodNamed } from '../salary.js';
import { fetchBoards } from './collect.js';

/** boards: company_boards rows for lever (see migrations/0003). */
export async function fetchLever({ boards = [] } = {}) {
  return fetchBoards(boards, fetchOne);
}

async function fetchOne(board) {
  const url = `https://api.lever.co/v0/postings/${board.slug}?mode=json`;
  const data = await fetchJson(url);
  const jobs = Array.isArray(data) ? data : [];
  return jobs
    .map((j) => ({ j, description: textOf(j) }))
    .map(({ j, description }) => ({
      source: 'lever',
      externalId: `${board.slug}-${j.id}`,
      title: j.text,
      company: board.company,
      location: locationOf(j),
      workMode: ['remote', 'hybrid', 'onsite'].find((m) => m === j.workplaceType?.replace('-', '')),
      pay: j.salaryRange?.min > 0 ? { min: j.salaryRange.min, max: j.salaryRange.max, currency: j.salaryRange.currency, period: periodNamed(j.salaryRange.interval) } : null,
      url: j.hostedUrl || j.applyUrl,
      tags: [...(j.categories?.team ? [j.categories.team] : []), ...(j.categories?.department ? [j.categories.department] : [])],
      description,
      postedAt: j.createdAt ? new Date(j.createdAt).toISOString() : null,
    }));
}

/** The requirements are often in lists of their own, after the description. */
export const textOf = (j) => stripHtml([
  j.descriptionPlain || j.description || '',
  ...(j.lists ?? []).map((l) => `<p>${l.text}</p><ul>${l.content}</ul>`),
  j.additionalPlain || j.additional || '',
].filter(Boolean).join('\n\n'));

function locationOf(j) {
  const all = [j.categories?.location, ...(j.categories?.allLocations ?? [])].filter(Boolean);
  return [...new Set(all)].join('; ') || 'Remote';
}
