import { request, stripHtml } from '../http.js';
import { collectSettled, isRelevant } from './collect.js';

// Searches come from the search_queries table (source = 'jooble').

export async function fetchJooble({ queries = [], maxAgeDays = 3 } = {}) {
  const apiKey = process.env.JOOBLE_API_KEY;
  if (!queries.length) return { jobs: [], warnings: [], queryResults: [] };

  const out = [];
  const since = new Date(Date.now() - maxAgeDays * 86_400_000).toISOString().slice(0, 10); // else half of them are months old
  // One query at a time: Jooble's free tier throttles bursts.
  const results = [];
  for (const q of queries) {
    const label = `jooble "${q.keywords}"${q.location ? ` in ${q.location}` : ''}`;
    results.push(await request(`https://jooble.org/api/${apiKey}`, {
      method: 'POST',
      label, // the key is in the URL path; keep it out of error messages
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ keywords: q.keywords, location: q.location, page: 1, ResultOnPage: 20, datecreatedfrom: since }),
    }).then((r) => ({ status: 'fulfilled', value: r.body }), (reason) => ({ status: 'rejected', reason })));
  }
  const { values, warnings } = collectSettled(results, queries.map((q) => `${q.keywords} / ${q.location || 'any'}`));
  const queryResults = queries.map((q, i) => results[i].status === 'fulfilled'
    ? { id: q.id, count: results[i].value?.jobs?.length || 0 }
    : { id: q.id, error: results[i].reason?.message || String(results[i].reason) });
  for (const data of values) {
    for (const j of data?.jobs || []) {
      const company = j.company || extractCompanyFromSnippet(j.snippet, j.link) || null;
      out.push({
        source: 'jooble',
        externalId: String(j.id || `${company}-${j.title}-${j.location}`).slice(0, 200),
        title: j.title,
        company,
        location: j.location || 'Unknown',
        url: j.link,
        tags: j.type ? [j.type] : [],
        description: stripHtml(j.snippet || ''),
        postedAt: j.updated,
        salary: j.salary,
      });
    }
  }
  return { jobs: out.filter(isRelevant), warnings, queryResults };
}

function extractCompanyFromSnippet(snippet, link) {
  if (!snippet) return null;
  const text = stripHtml(snippet);
  // Common patterns: "Company Name is hiring", "About Company Name:", "Join Company Name"
  const patterns = [
    /^([A-Z][A-Za-z0-9&.\- ]{2,40})\s+(is|are)\s+(?:hiring|looking|seeking|searching)/,
    /^Join\s+([A-Z][A-Za-z0-9&.\- ]{2,40})/,
    /^About\s+([A-Z][A-Za-z0-9&.\- ]{2,40})[:.,]/,
    /^At\s+([A-Z][A-Za-z0-9&.\- ]{2,40})[,.\s]/,
  ];
  for (const re of patterns) {
    const m = text.match(re);
    if (m) return m[1].trim();
  }
  // Fallback: try to extract from URL path
  if (link) {
    const urlMatch = link.match(/\/(?:companies|jobs|at|company)\/([a-z0-9-]{3,40})/i);
    if (urlMatch) return urlMatch[1].replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
  }
  return null;
}
