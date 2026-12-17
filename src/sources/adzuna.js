import { fetchJson, stripHtml } from '../http.js';
import { createPace } from '../pace.js';
import { collectSettled, isRelevant } from './collect.js';

// Searches come from the search_queries table (source = 'adzuna'); countries from the
// sources.adzunaCountries setting (codes Adzuna supports: https://developer.adzuna.com/docs).
// A free key may ask 25 times a minute. All at once, a third of the searches failed.
const inTurn = createPace();
const LIMITS = { rpm: 24, tpm: Infinity };
const CURRENCY = { gb: 'GBP', us: 'USD', ca: 'CAD', au: 'AUD', nz: 'NZD', sg: 'SGD', ch: 'CHF', pl: 'PLN', br: 'BRL', mx: 'MXN', za: 'ZAR', in: 'INR' };

export async function fetchAdzuna({ queries = [], countries = [], maxAgeDays = 3 } = {}) {
  const appId = process.env.ADZUNA_APP_ID;
  const appKey = process.env.ADZUNA_APP_KEY;
  if (!queries.length || !countries.length) return { jobs: [], warnings: [], queryResults: [] };

  const requests = [];
  for (const country of countries) {
    for (const q of queries) {
      const url = `https://api.adzuna.com/v1/api/jobs/${country}/search/1?app_id=${appId}&app_key=${appKey}&results_per_page=20&what=${encodeURIComponent(q.keywords)}&max_days_old=${maxAgeDays}&content-type=application/json`;
      requests.push({ country, q, url });
    }
  }
  const results = await Promise.allSettled(requests.map(async (r) => {
    await inTurn('adzuna', 0, LIMITS);
    return fetchJson(r.url);
  }));
  // Labels leave out the URL: it carries the app key.
  const { values, warnings } = collectSettled(results, requests.map((r) => `${r.country} "${r.q.keywords}"`));
  const queryResults = summarizeByQuery(queries, requests, results);
  const out = [];
  const countryOf = new Map(results.map((r, i) => [r.value, requests[i].country]));
  for (const data of values) {
    const currency = CURRENCY[countryOf.get(data)] ?? 'EUR';
    for (const j of data?.results || []) {
      out.push({
        source: 'adzuna',
        externalId: String(j.id),
        title: j.title,
        company: j.company?.display_name,
        location: j.location?.display_name || 'Unknown',
        url: j.redirect_url,
        tags: j.category ? [j.category.label] : [],
        description: stripHtml(j.description || ''),
        postedAt: j.created,
        // Without pay in the posting, Adzuna guesses it: that isn't what the employer says.
        pay: j.salary_min > 0 && String(j.salary_is_predicted) !== '1' ? { min: j.salary_min, max: j.salary_max, currency } : null,
      });
    }
  }
  return { jobs: out.filter(isRelevant), warnings, queryResults };
}

// One result per search across all countries: its job count, or the first error when
// every country failed for it.
function summarizeByQuery(queries, requests, results) {
  return queries.map((q) => {
    let count = 0, ok = 0, firstError = null;
    requests.forEach((r, i) => {
      if (r.q !== q) return;
      const res = results[i];
      if (res.status === 'fulfilled') { ok++; count += res.value?.results?.length || 0; }
      else firstError ??= `${r.country}: ${res.reason?.message || res.reason}`;
    });
    return ok ? { id: q.id, count } : { id: q.id, error: firstError || 'no countries configured' };
  });
}
