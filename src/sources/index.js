import { fetchRemotive } from './remotive.js';
import { fetchRemoteOk } from './remoteok.js';
import { fetchWeWorkRemotely } from './weworkremotely.js';
import { fetchArbeitnow } from './arbeitnow.js';
import { fetchHimalayas } from './himalayas.js';
import { fetchHackerNews } from './hackernews.js';
import { fetchLinkedIn } from './linkedin.js';
import { fetchLinkedInAlerts } from './linkedin-alerts.js';
import { fetchIndeedAlerts } from './indeed-alerts.js';
import { fetchGreenhouse } from './greenhouse.js';
import { fetchLever } from './lever.js';
import { fetchAshby } from './ashby.js';
import { fetchAdzuna } from './adzuna.js';
import { fetchJooble } from './jooble.js';
import { fetchYCombinator } from './ycombinator.js';
import { gmailReady } from '../gmail.js';
import { loadProfile } from '../candidate.js';
import { getDb, LATE_DAYS, logSourceHealth, logQuietSource } from '../db.js';
import { getSourceSwitches, listSearchQueries, listCompanyBoards, recordSearchResults, recordBoardResults } from '../config-store.js';

// Which of these run is decided by the sources table; their searches and company boards come from
// search_queries and company_boards (see migrations/0003). `ready` says whether .env has what a
// source `needs`: until then it is skipped.
export const ALL_SOURCES = [
  { name: 'greenhouse', fetch: fetchGreenhouse },
  { name: 'lever', fetch: fetchLever },
  { name: 'ashby', fetch: fetchAshby },
  { name: 'linkedin_alerts', fetch: fetchLinkedInAlerts, ready: gmailReady, needs: 'your Gmail in .env' },
  { name: 'indeed_alerts', fetch: fetchIndeedAlerts, ready: gmailReady, needs: 'your Gmail in .env' },
  { name: 'adzuna', fetch: fetchAdzuna, ready: () => !!(process.env.ADZUNA_APP_ID && process.env.ADZUNA_APP_KEY), needs: 'a free key in .env' },
  { name: 'jooble', fetch: fetchJooble, ready: () => !!process.env.JOOBLE_API_KEY, needs: 'a free key in .env' },
  { name: 'ycombinator', fetch: fetchYCombinator },
  { name: 'remotive', fetch: fetchRemotive },
  { name: 'remoteok', fetch: fetchRemoteOk },
  { name: 'weworkremotely', fetch: fetchWeWorkRemotely },
  { name: 'arbeitnow', fetch: fetchArbeitnow },
  { name: 'himalayas', fetch: fetchHimalayas },
  { name: 'hackernews', fetch: fetchHackerNews },
  // LinkedIn's user agreement forbids software that searches its site: only for who switches it on.
  { name: 'linkedin', fetch: fetchLinkedIn, optIn: true },
];

/** Whether a source is switched on. One without a row in the sources table is, unless it is opt-in. */
export const isSourceOn = (switches, name) => switches.get(name) ?? !ALL_SOURCES.find((s) => s.name === name)?.optIn;
export const isSourceReady = ({ ready }) => !ready || ready();
/** Whether postings may be read from LinkedIn's own pages: only with its search switched on. */
export const readsLinkedInPages = async () => isSourceOn(await getSourceSwitches(), 'linkedin');

const BOARD_SOURCES = new Set(['greenhouse', 'ashby', 'lever']);
const SEARCH_SOURCES = new Set(['linkedin', 'jooble', 'adzuna']);

/** Everything the sources need from the database for one run. */
export async function loadSourceConfig(settings) {
  const [switches, queries, boards] = await Promise.all([
    getSourceSwitches(),
    listSearchQueries({ enabledOnly: true }),
    listCompanyBoards({ enabledOnly: true }),
  ]);
  return { switches, queries, boards, adzunaCountries: settings['sources.adzunaCountries'], maxAgeDays: await daysToLookBack(settings['run.maxJobAgeDays']), home: (await loadProfile()).homeCountry };
}

/** How many days of postings to ask for: back to the last run that worked when some were missed, at most two weeks. */
async function daysToLookBack(days) {
  const p = await getDb();
  const [[last]] = await p.query("SELECT TIMESTAMPDIFF(HOUR, MAX(started_at), NOW()) AS hours FROM pipeline_runs WHERE status IN ('ok', 'partial')");
  return Math.max(days, Math.min(LATE_DAYS, Math.ceil((last.hours ?? 0) / 24) + 1));
}

/**
 * Fetch every enabled source. Sources run side by side; src/http.js caps how many
 * requests are in flight at once. A source returns either a job array or
 * { jobs, warnings, queryResults?, boardResults?, listings? }, and throws when it got nothing. One that is fine
 * but had nothing to read says why in `idle`.
 * Returns { jobs, report, disabledBoards, listings } with one report entry per source.
 */
export async function fetchAllSources({ onProgress, config }) {
  const sources = ALL_SOURCES.filter((s) => {
    if (!isSourceOn(config.switches, s.name) || !isSourceReady(s)) return false;
    // A board or search source with nothing configured has nothing to fetch; running it
    // would only log "0 jobs" and raise a false source-health warning.
    if (BOARD_SOURCES.has(s.name)) return config.boards.some((b) => b.ats === s.name);
    if (SEARCH_SOURCES.has(s.name)) return config.queries.some((q) => q.source === s.name);
    return true;
  });
  const queryResults = [];
  const boardResults = [];
  const listings = [];
  const report = await Promise.all(
    sources.map(async (s) => {
      const t0 = Date.now();
      const ctx = {
        queries: config.queries.filter((q) => q.source === s.name),
        boards: config.boards.filter((b) => b.ats === s.name),
        countries: config.adzunaCountries,
        maxAgeDays: config.maxAgeDays,
        home: config.home,
      };
      try {
        const out = await s.fetch(ctx);
        const { jobs, warnings = [] } = Array.isArray(out) ? { jobs: out } : out;
        queryResults.push(...(out.queryResults || []));
        boardResults.push(...(out.boardResults || []));
        listings.push(...(out.listings || []));
        const ms = Date.now() - t0;
        const entry = { source: s.name, count: jobs.length, ms, warnings, jobs, idle: out.idle };
        onProgress?.(entry);
        const healthNote = warnings.length ? `partial: ${warnings.length} request(s) failed; ${warnings[0]}` : null;
        await (out.idle ? logQuietSource(s.name, ms, out.idle) : logSourceHealth(s.name, jobs.length, ms, healthNote)).catch(() => {});
        return entry;
      } catch (err) {
        boardResults.push(...(err.boardResults || []));
        const ms = Date.now() - t0;
        const entry = { source: s.name, count: 0, ms, error: err.message, warnings: [], jobs: [] };
        onProgress?.(entry);
        await logSourceHealth(s.name, 0, ms, err.message).catch(() => {});
        return entry;
      }
    })
  );
  await recordSearchResults(queryResults).catch(() => {});
  const disabledBoardIds = await recordBoardResults(boardResults).catch(() => []);
  const disabledBoards = config.boards.filter((b) => disabledBoardIds.includes(b.id));
  return {
    jobs: report.flatMap((r) => r.jobs),
    report: report.map(({ jobs, ...rest }) => rest),
    disabledBoards,
    listings,
  };
}
