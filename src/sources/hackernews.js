import { fetchJson, stripHtml } from '../http.js';
import { classifyRole } from '../relevance.js';

// "Ask HN: Who is hiring? (December 2026)" goes up on the first weekday of a month, always from this account. Asked by
// date: by relevance, the search answers with a busy thread from years ago.
const THREADS = 'https://hn.algolia.com/api/v1/search_by_date?tags=story,author_whoishiring&hitsPerPage=10';
const ITEM = (id) => `https://hn.algolia.com/api/v1/items/${id}`;
const MAX_AGE_DAYS = 45;

const REMOTE_RE = /(?<!\b(?:no|not|non)[- ])\bREMOTE\b/i;
const JS_TECH_RE = /\b(javascript|typescript|node\.?js|vue\.?js|react\.?js|react|vue|nuxt|next\.?js|angular|express|graphql)\b/i;

/** This month's thread out of the account's stories, or null. */
export const newestThread = (stories, now = Date.now()) => stories
  .filter((h) => /who is hiring\?/i.test(h.title || '') && now - Date.parse(h.created_at) < MAX_AGE_DAYS * 86_400_000)
  .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))[0] ?? null;

export async function fetchHackerNews() {
  const story = newestThread((await fetchJson(THREADS)).hits || []);
  if (!story) throw new Error("this month's \"Who is hiring?\" thread wasn't found");
  const thread = await fetchJson(ITEM(story.objectID));
  return (thread.children || []).filter((c) => c.text).map(readComment)
    .filter((j) => REMOTE_RE.test(j.description) && JS_TECH_RE.test(j.description) && classifyRole(j.title, j.tags, j.description).keep);
}

const ROLE = /\b(?:engineer(?:s|ing)?|developers?|programmers?|full[- ]?stack|front[- ]?end|back[- ]?end|software|architects?|sre|devops|designers?|managers?|scientists?|cto|head of)\b/i;
const tidy = (s) => s.replace(/https?:\/\/\S+/g, '').replace(/\(\s*\)/g, '').replace(/\s+/g, ' ').replace(/^[\s,:–-]+|[\s,:–-]+$/g, '');

/** "Quay (YC S21) | Senior Engineer | Remote (EU) | Full-time": company, role and place stand in the first line. */
export function readComment(c) {
  const text = stripHtml(c.text);
  const head = text.split('\n')[0];
  const parts = head.split(head.includes('|') ? '|' : /\s+[-–—]\s+/).map(tidy).filter(Boolean);
  const company = (parts[0] ?? '').replace(/\s*\((?:YC|https?:)[^)]*\)/i, '').slice(0, 120) || 'Hacker News listing';
  const role = parts.slice(1).find((p) => ROLE.test(p) && p.length <= 160);
  return {
    source: 'hackernews',
    externalId: String(c.id),
    title: role ?? `Engineers at ${company}`,
    company,
    location: placeIn(text),
    workMode: REMOTE_RE.test(head) ? 'remote' : undefined,
    url: `https://news.ycombinator.com/item?id=${c.id}`,
    tags: extractTags(text),
    description: text,
    postedAt: c.created_at,
  };
}

const EVERYWHERE = /^(?:(?:100%|fully)?\s*remote)?\W*(?:worldwide|global(?:ly)?|anywhere(?: in the world)?)\W*$/i;
/**
 * Where a posting may be done from, by its first line: "Quay | Remote (USA) | Full-time". What comes after it is
 * about the company, and its customers are worldwide more often than its jobs.
 */
export function placeIn(text) {
  const head = text.split('\n')[0];
  if (head.split('|').some((part) => EVERYWHERE.test(part.trim()))) return 'Worldwide';
  return head.match(/REMOTE\s*\(([^)]+)\)/i)?.[1].trim() ?? 'Remote';
}

function extractTags(text) {
  const tags = [];
  const matchers = ['javascript', 'typescript', 'node', 'vue', 'react', 'nuxt', 'next.js', 'angular', 'graphql', 'postgres', 'mysql', 'mongodb', 'redis', 'docker', 'aws', 'gcp', 'azure'];
  for (const t of matchers) {
    if (new RegExp(`\\b${t.replace('.', '\\.')}\\b`, 'i').test(text)) tags.push(t);
  }
  return tags;
}
