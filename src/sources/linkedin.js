import { fetchText, stripHtml, stripHtmlInline, decodeEntities, sleep } from '../http.js';

// LinkedIn's public job search, with the searches from the search_queries table (source = 'linkedin').
// LinkedIn's user agreement forbids software that searches or copies its site, so this source is off
// and Settings only shows it once it has been used. The allowed way is linkedin-alerts.js. To use this one at your own risk:
//   UPDATE sources SET enabled = 1 WHERE name = 'linkedin';

const BASE = 'https://www.linkedin.com/jobs-guest/jobs/api/seeMoreJobPostings/search';

/** A job found on LinkedIn, by searching it or through an alert. Its number is LinkedIn's own. */
export const isLinkedInJob = (job) => job.source === 'linkedin' || job.source === 'linkedin_alerts';

/** The company's logo in a piece of LinkedIn's HTML, the last one when there are more. A company without one has a grey stand-in from another address. */
export function logoIn(html) {
  const logos = html.matchAll(/<img\b[^>]*?\b(?:src|data-delayed-url)="(https:\/\/media\.licdn\.com\/[^"]*company-logo[^"]*)"/gi);
  return decodeEntities([...logos].at(-1)?.[1]) || null;
}

const BROWSER_HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  'Accept-Language': 'en-US,en;q=0.9',
  Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
};

// LinkedIn rate-limits the guest endpoints hard. Space searches out, back off on 429,
// and stop early once it keeps refusing rather than burning through every search.
const THROTTLE_MS = 3000;
const MAX_CONSECUTIVE_RATE_LIMITS = 2;

export async function fetchLinkedIn({ queries = [] } = {}) {
  const seen = new Map();
  const warnings = [];
  const queryResults = [];
  if (!queries.length) return { jobs: [], warnings, queryResults };
  let ok = 0;
  let rateLimitedInARow = 0;
  for (let i = 0; i < queries.length; i++) {
    const search = queries[i];
    const label = `"${search.keywords}" (${search.location || "Worldwide"})`;
    try {
      const html = await fetchSearchHtml(search);
      const cards = parseCards(html);
      for (const job of cards) {
        if (!seen.has(job.externalId)) seen.set(job.externalId, job);
      }
      queryResults.push({ id: search.id, count: cards.length });
      ok++;
      rateLimitedInARow = 0;
    } catch (err) {
      warnings.push(`${label}: ${err.message}`);
      queryResults.push({ id: search.id, error: err.message });
      rateLimitedInARow = err.status === 429 ? rateLimitedInARow + 1 : 0;
      if (rateLimitedInARow >= MAX_CONSECUTIVE_RATE_LIMITS) {
        const skipped = queries.slice(i + 1);
        if (skipped.length) warnings.push(`stopped after repeated rate limiting; skipped ${skipped.length} search(es)`);
        for (const q of skipped) queryResults.push({ id: q.id, error: "skipped: LinkedIn was rate limiting" });
        break;
      }
    }
    await sleep(THROTTLE_MS + Math.floor(Math.random() * 1500));
  }
  if (!ok) throw new Error(`all searches failed; first: ${warnings[0]}`);
  return { jobs: [...seen.values()], warnings, queryResults };
}

async function fetchSearchHtml(search) {
  const params = new URLSearchParams({
    keywords: search.keywords,
    location: search.location || 'Worldwide',
    f_TPR: 'r604800',
    start: '0',
    ...(search.params?.f_E ? { f_E: search.params.f_E } : {}),
  });
  return fetchHtmlPolite(`${BASE}?${params}`, { retries: 2 });
}

function fetchHtmlPolite(url, { retries }) {
  // Browser headers replace the bot user agent; 429s wait 8s, then 24s.
  return fetchText(url, { headers: BROWSER_HEADERS, retries, baseDelayMs: 8000, timeoutMs: 25_000 });
}

/**
 * One posting: { text, closed }. text is null when the page has none, and closed when it doesn't say whether
 * they still take applications. Throws when LinkedIn doesn't answer.
 */
export async function readLinkedInJob(externalId) {
  let html;
  try {
    html = await fetchHtmlPolite(`https://www.linkedin.com/jobs-guest/jobs/api/jobPosting/${externalId}`, { retries: 1 });
  } catch (err) {
    if (err.status === 404 || err.status === 410) return { text: null, closed: true };
    throw err;
  }
  return parsePosting(html);
}

export function parsePosting(html) {
  const text = html.match(/<div[^>]*class="[^"]*description__text[^"]*"[^>]*>([\s\S]*?)<\/div>\s*<\/section>/i)
    || html.match(/<div[^>]*class="[^"]*show-more-less-html__markup[^"]*"[^>]*>([\s\S]*?)<\/div>/i);
  const closed = /class="[^"]*closed-job|No longer accepting applications/i.test(html) || (/top-?card/i.test(html) ? false : null);
  return { text: text ? stripHtml(text[1]).slice(0, 8000) : null, closed };
}

/** The jobs on a page of search results. */
export function parseCards(html) {
  const jobs = [];
  const cardRe = /<li[^>]*>([\s\S]*?)<\/li>/g;
  let m;
  while ((m = cardRe.exec(html)) !== null) {
    const card = m[1];
    const job = parseCard(card);
    if (job) jobs.push(job);
  }
  return jobs;
}

function parseCard(card) {
  const linkMatch = card.match(/<a[^>]*class="[^"]*base-card__full-link[^"]*"[^>]*href="([^"]+)"/i)
    || card.match(/<a[^>]*href="(https:\/\/www\.linkedin\.com\/jobs\/view\/[^"]+)"/i);
  if (!linkMatch) return null;
  const url = decodeEntities(linkMatch[1]).split('?')[0];
  const externalId = extractJobId(url);
  if (!externalId) return null;

  const title = extractText(card, /<h3[^>]*class="[^"]*base-search-card__title[^"]*"[^>]*>([\s\S]*?)<\/h3>/i);
  const company = extractText(card, /<h4[^>]*class="[^"]*base-search-card__subtitle[^"]*"[^>]*>([\s\S]*?)<\/h4>/i);
  const location = extractText(card, /<span[^>]*class="[^"]*job-search-card__location[^"]*"[^>]*>([\s\S]*?)<\/span>/i);
  const dateMatch = card.match(/<time[^>]*datetime="([^"]+)"/i);
  if (!title) return null;

  return {
    source: 'linkedin',
    externalId,
    title,
    company,
    location: location || 'Remote',
    url,
    tags: [],
    description: stripHtml(card),
    postedAt: dateMatch ? dateMatch[1] : null,
    logo: logoIn(card),
  };
}

function extractText(card, re) {
  const m = card.match(re);
  if (!m) return null;
  return stripHtmlInline(m[1]) || null;
}

function extractJobId(url) {
  const m = url.match(/\/jobs\/view\/(?:[^/?]+-)?(\d+)/);
  return m ? m[1] : null;
}
