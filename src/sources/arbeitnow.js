import { fetchJson, stripHtml } from '../http.js';

const URL = 'https://www.arbeitnow.com/api/job-board-api';
const MAX_PAGES = 8; // of 300 jobs, the newest first: about three days
const KEEP_TAG_REGEX = /\b(javascript|typescript|node|vue|react|nuxt|next|angular|frontend|front-end|backend|back-end|full-stack|fullstack|software|engineer|developer|web)\b/i;

export async function fetchArbeitnow({ maxAgeDays = 3 } = {}) {
  const since = Date.now() / 1000 - maxAgeDays * 86_400;
  const seen = new Map();
  const warnings = [];
  for (let page = 1; page <= MAX_PAGES; page += 1) {
    let jobs = [];
    try {
      jobs = (await fetchJson(`${URL}?page=${page}`)).data ?? [];
    } catch (e) {
      if (page === 1) throw e;
      warnings.push(`page ${page}: ${e.message}`);
    }
    for (const j of jobs) seen.set(j.slug, j);
    if (!jobs.length || jobs.every((j) => j.created_at < since)) break; // what was put up again is in between
  }
  const found = [...seen.values()]
    .filter((j) => isRelevant(j))
    .map((j) => ({
      source: 'arbeitnow',
      externalId: j.slug,
      title: j.title,
      company: j.company_name,
      location: j.location || 'Remote',
      workMode: j.remote ? 'remote' : undefined,
      url: j.url,
      tags: j.tags || [],
      description: stripHtml(j.description),
      postedAt: j.created_at ? new Date(j.created_at * 1000).toISOString() : null,
    }));
  return { jobs: found, warnings };
}

function isRelevant(j) {
  const hay = `${j.title} ${(j.tags || []).join(' ')}`;
  return KEEP_TAG_REGEX.test(hay);
}
