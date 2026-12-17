import { fetchJson, fixAccents, stripHtml } from '../http.js';

const URL = 'https://remoteok.com/api';
const KEEP_TAGS = new Set([
  'javascript', 'typescript', 'node', 'nodejs', 'vue', 'vuejs', 'react', 'reactjs',
  'nuxt', 'next', 'nextjs', 'angular', 'frontend', 'front-end', 'backend', 'back-end',
  'full-stack', 'fullstack', 'full stack', 'software', 'engineer', 'developer', 'web',
  'api', 'graphql', 'rest', 'express', 'tailwind',
]);

export async function fetchRemoteOk() {
  const raw = await fetchJson(URL);
  const jobs = Array.isArray(raw) ? raw.slice(1) : [];
  return jobs
    .filter((j) => hasRelevantTags(j.tags) || mentionsRelevantTech(`${j.position} ${j.description}`))
    .map((j) => ({
      source: 'remoteok',
      externalId: String(j.id),
      title: fixAccents(j.position),
      company: fixAccents(j.company),
      location: j.location?.trim() || 'Remote', // without a place nobody knows whom it's for
      workMode: 'remote',
      pay: j.salary_min > 0 ? { min: j.salary_min, max: j.salary_max, currency: 'USD' } : null,
      url: j.url || j.apply_url,
      tags: j.tags || [],
      description: fixAccents(stripHtml(j.description)),
      postedAt: j.date,
      logo: j.company_logo || j.logo,
    }));
}

function hasRelevantTags(tags) {
  if (!Array.isArray(tags)) return false;
  return tags.some((t) => KEEP_TAGS.has(String(t).toLowerCase()));
}

function mentionsRelevantTech(text) {
  if (!text) return false;
  return /\b(javascript|typescript|node\.?js|vue\.?js|react\.?js|nuxt|next\.?js|angular|express|graphql)\b/i.test(text);
}
