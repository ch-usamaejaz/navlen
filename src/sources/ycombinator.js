import { fetchText } from '../http.js';
import { classifyRole } from '../relevance.js';
import { collectSettled } from './collect.js';

const SITE = 'https://www.ycombinator.com';
// Each page shows a few dozen jobs, and not the same ones.
const PAGES = ['/jobs', '/jobs/role/software-engineer', '/jobs/location/remote'];

export async function fetchYCombinator() {
  const { values, warnings } = collectSettled(await Promise.allSettled(PAGES.map((path) => fetchText(`${SITE}${path}`))), PAGES);
  const found = new Map(values.flatMap(extractEmbeddedJobs).map((j) => [j.id, j]));
  if (!found.size) throw new Error('no job data found in the page; the YC jobs page layout may have changed');
  const jobs = [...found.values()]
    .filter((j) => j.role === 'eng' || /\b(engineer|developer|programmer)\b/i.test(j.title || ''))
    .filter((j) => classifyRole(j.title, j.skills ?? [], j.companyOneLiner ?? '').keep)
    .filter((j) => !/\b(only|required)\b/i.test(j.visa || '') || /\b(not required|none|will sponsor|sponsor)\b/i.test(j.visa || ''))
    .map((j) => ({
      source: 'ycombinator',
      externalId: String(j.id),
      title: j.title,
      company: j.companyName,
      location: j.location || 'Remote',
      url: j.url ? new URL(j.url, SITE).href : (j.applyUrl || ''),
      tags: [...(j.skills || []), j.companyBatchName, j.roleSpecificType].filter(Boolean),
      description: `${j.companyOneLiner || ''}\n\n${j.title} at ${j.companyName} (${j.companyBatchName || 'YC'}).\nLocation: ${j.location}.\nType: ${j.type || ''}. ${j.roleSpecificType ? 'Focus: ' + j.roleSpecificType + '.' : ''}\nMin experience: ${j.minExperience || 'unspecified'}.\nSalary: ${j.salaryRange || 'undisclosed'}. Equity: ${j.equityRange || 'undisclosed'}.\nVisa: ${j.visa || 'unspecified'}.\nSkills: ${(j.skills || []).join(', ')}.`,
      postedAt: null,
      upSince: agoToDate(j.createdAt), // too rough to sort by
      logo: j.companyLogoUrl,
    }));
  return { jobs, warnings };
}

const UNITS = { minute: 1 / 1440, hour: 1 / 24, day: 1, month: 30.4, year: 365 };
/** "about 1 year", "11 days" or "over 2 years" before now, or null. */
export function agoToDate(text, now = Date.now()) {
  const [, n, unit] = /(\d+)\s*(minute|hour|day|month|year)s?\b/.exec(text ?? '') ?? [];
  return unit ? new Date(now - n * UNITS[unit] * 86_400_000) : null;
}

export function extractEmbeddedJobs(html) {
  // YC embeds job data as HTML-entity-encoded JSON inside React props.
  // Find each "{\"id\":NUMBER,\"title\":...}" object and grab a 2KB window after the start.
  const out = [];
  const seen = new Set();
  const decoded = html.replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&#x27;/g, "'");
  const startRe = /\{"id":(\d+),"title":"/g;
  let m;
  while ((m = startRe.exec(decoded)) !== null) {
    const id = m[1];
    if (seen.has(id)) continue;
    const snippet = decoded.slice(m.index, m.index + 3000);
    const title = field(snippet, 'title');
    const companyName = field(snippet, 'companyName');
    if (!title || !companyName) continue;
    seen.add(id);
    out.push({
      id,
      title: unescapeJsonString(title),
      url: unescapeJsonString(field(snippet, 'url')),
      applyUrl: unescapeJsonString(field(snippet, 'applyUrl')),
      companyName: unescapeJsonString(companyName),
      companyLogoUrl: unescapeJsonString(field(snippet, 'companyLogoUrl')),
      companyBatchName: unescapeJsonString(field(snippet, 'companyBatchName')),
      companyOneLiner: unescapeJsonString(field(snippet, 'companyOneLiner')),
      location: unescapeJsonString(field(snippet, 'location')),
      type: unescapeJsonString(field(snippet, 'type')),
      role: unescapeJsonString(field(snippet, 'role')),
      roleSpecificType: unescapeJsonString(field(snippet, 'roleSpecificType')),
      createdAt: field(snippet, 'createdAt'),
      visa: unescapeJsonString(field(snippet, 'visa')),
      salaryRange: unescapeJsonString(field(snippet, 'salaryRange')),
      equityRange: unescapeJsonString(field(snippet, 'equityRange')),
      minExperience: unescapeJsonString(field(snippet, 'minExperience')),
      skills: arrField(snippet, 'skills'),
    });
  }
  return out;
}

function field(snippet, key) {
  const re = new RegExp(`"${key}":"((?:[^"\\\\]|\\\\.)*)"`);
  return snippet.match(re)?.[1] || '';
}

function arrField(snippet, key) {
  const re = new RegExp(`"${key}":\\[([^\\]]*)\\]`);
  const match = snippet.match(re)?.[1] || '';
  return (match.match(/"([^"]+)"/g) || []).map((s) => s.slice(1, -1));
}

function unescapeJsonString(s) {
  return s.replace(/\\"/g, '"').replace(/\\n/g, '\n').replace(/\\\\/g, '\\');
}
