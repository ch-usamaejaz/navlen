import { XMLParser } from 'fast-xml-parser';
import { decodeEntities, fetchText, stripHtml, stripHtmlInline } from '../http.js';
import { collectSettled } from './collect.js';

const FEEDS = [
  'https://weworkremotely.com/categories/remote-programming-jobs.rss',
  'https://weworkremotely.com/categories/remote-full-stack-programming-jobs.rss',
  'https://weworkremotely.com/categories/remote-front-end-programming-jobs.rss',
  'https://weworkremotely.com/categories/remote-back-end-programming-jobs.rss',
];

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  processEntities: false,
});

/** What the site calls nearly every job, also the ones that only hire in one country. */
export const SITE_LABEL = 'Anywhere in the World';
const HEADQUARTERS = /^\s*Headquarters:(?!\s*URL:)\s*([^\n]{1,250}?)(?=\s+URL:|\s*\n|\s*$)/i;

/**
 * Where a job may be done from. The text starts with the place the employer gave: "Headquarters: Remote - USA".
 * That counts for more than the site's label when it names a place to be remote in. Just a city is where they are,
 * and just "Remote" adds nothing.
 */
export function placeOf(region, description) {
  const label = region || 'Remote';
  if (label !== SITE_LABEL) return label; // "USA Only": the employer chose that
  const place = HEADQUARTERS.exec(description ?? '')?.[1];
  const isPlace = /\bremote\b/i.test(place ?? '') && /\p{L}/u.test(place.replace(/\b(?:remote|remotely|fully|100%|only|first|job)\b/gi, ''));
  return isPlace ? place : label;
}

export async function fetchWeWorkRemotely() {
  const results = await Promise.allSettled(FEEDS.map((u) => fetchText(u)));
  const { values, warnings } = collectSettled(results, FEEDS);
  const seen = new Map();
  for (const xml of values) {
    const parsed = parser.parse(xml);
    const items = parsed?.rss?.channel?.item || [];
    const list = Array.isArray(items) ? items : [items];
    for (const it of list) {
      const guid = typeof it.guid === 'object' ? it.guid['#text'] || it.guid : it.guid;
      if (!guid || seen.has(guid)) continue;
      seen.set(guid, it);
    }
  }
  const jobs = [...seen.entries()].map(([guid, it]) => {
    // The parser runs with processEntities off, so titles can carry "&amp;" etc.
    // Names with an "&" come encoded twice.
    const rawTitle = decodeEntities(stripHtmlInline(String(it.title || '')));
    const title = rawTitle.replace(/^[^:]+:\s*/, '').trim();
    const company = (() => {
      const m = rawTitle.match(/^([^:]+):/);
      return m ? m[1].trim() : null;
    })();
    const description = stripHtml(it.description);
    return {
      source: 'weworkremotely',
      externalId: guid,
      title: title || rawTitle,
      company,
      location: placeOf(it.region && stripHtmlInline(String(it.region)), description),
      workMode: 'remote',
      url: it.link || guid,
      tags: it.category ? [stripHtmlInline(String(it.category))] : [],
      description,
      postedAt: it.pubDate,
      logo: decodeEntities(it['media:content']?.['@_url']),
    };
  });
  return { jobs, warnings };
}
