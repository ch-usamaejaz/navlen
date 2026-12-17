import { fetchJson, stripHtml } from '../http.js';
import { fetchBoards } from './collect.js';

/** boards: company_boards rows for greenhouse (see migrations/0003). */
export async function fetchGreenhouse({ boards = [] } = {}) {
  return fetchBoards(boards, fetchOne);
}

async function fetchOne(board) {
  const url = `https://boards-api.greenhouse.io/v1/boards/${board.slug}/jobs?content=true`;
  const data = await fetchJson(url);
  const jobs = data.jobs || [];
  return jobs
    .map((j) => ({ j, description: stripHtml(j.content || '') }))
    .map(({ j, description }) => ({
      source: 'greenhouse',
      externalId: `${board.slug}-${j.id}`,
      title: j.title,
      company: board.company,
      location: j.location?.name || 'Remote',
      url: j.absolute_url,
      tags: extractTags(j),
      description,
      // updated_at changes whenever a company edits an old posting; first_published is
      // the real posting date.
      postedAt: j.first_published || j.updated_at,
    }));
}

function extractTags(j) {
  const tags = [];
  if (j.departments) for (const d of j.departments) tags.push(d.name);
  return tags;
}
