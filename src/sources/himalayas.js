import { fetchJson, stripHtml } from '../http.js';
import { countryCode } from '../regions.js';
import { periodNamed } from '../salary.js';
import { collectSettled } from './collect.js';

// https://himalayas.app/api. The search takes your country, and answers with the jobs open to people who live there,
// the worldwide ones included. Its browse address ignores every filter: that is the newest of 100,000 jobs of any kind.
const SEARCHES = ['software engineer', 'full stack', 'frontend', 'backend', 'typescript', 'react', 'vue', 'node.js'];
const PAGES = 2; // of 20, the newest first

/** home: the country you live in, by name. */
export async function fetchHimalayas({ home = '' } = {}) {
  const code = countryCode(home);
  const where = code ? `country=${code}` : 'worldwide=true';
  const urls = SEARCHES.flatMap((q) => Array.from({ length: PAGES }, (_, i) => `https://himalayas.app/jobs/api/search?q=${encodeURIComponent(q)}&${where}&sort=recent&page=${i + 1}`));
  const results = [];
  for (const url of urls) results.push(...await Promise.allSettled([fetchJson(url)])); // one at a time: without a key the limit is low
  const { values, warnings } = collectSettled(results, urls);
  const seen = new Map();
  for (const data of values) for (const j of data?.jobs || []) if (j.guid && !seen.has(j.guid)) seen.set(j.guid, j);
  return { jobs: [...seen.values()].map((j) => toJob(j, home)), warnings };
}

/** Jobs can be open to 150 countries, and only the first dozen would fit: yours comes first. */
export function placeFor(countries, home) {
  const all = countries ?? [];
  if (!all.length) return 'Worldwide';
  if (all.length <= 5) return all.join(', ');
  return all.includes(home) ? `Remote, ${home} and ${all.length - 1} other countries` : `Remote, ${all.slice(0, 4).join(', ')} and ${all.length - 4} other countries`;
}

export const toJob = (j, home) => ({
  source: 'himalayas',
  externalId: j.guid,
  title: j.title,
  company: j.companyName,
  location: placeFor(j.locationRestrictions, home),
  workMode: 'remote',
  url: j.applicationLink,
  tags: [...(j.categories || []), ...(j.seniority || [])],
  description: stripHtml(j.description || j.excerpt),
  postedAt: j.pubDate ? new Date(j.pubDate * 1000).toISOString() : null,
  pay: j.minSalary > 0 ? { min: j.minSalary, max: j.maxSalary, currency: j.currency, period: periodNamed(j.salaryPeriod) } : null,
  logo: j.companyLogo,
});
