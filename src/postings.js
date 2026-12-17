// Is the job real? Every place a job was put up is a posting (job_postings): since when it is there, and
// whether it still is. The runs read that from the employers' own boards, which list every open job, and
// from the posting's page on the sites that say so. No AI: it compares lists and dates, and says what it saw.
import { createHash } from 'node:crypto';
import { getDb, newJobSql, THIN_CHARS, updateJobDescription } from './db.js';
import { isRecruiter, nameKeys } from './company-names.js';
import { factsOf, READER, REMOTE_ONLY } from './facts.js';
import { loadSettings } from './settings.js';
import { loadProfile } from './candidate.js';
import { remoteElsewhere, saysAnywhere } from './regions.js';
import { HttpError, request, sleep } from './http.js';
import { readLinkedInJob } from './sources/linkedin.js';
import { fetchAshby } from './sources/ashby.js';
import { fetchGreenhouse } from './sources/greenhouse.js';
import { fetchLever } from './sources/lever.js';
import { listCompanyBoards } from './config-store.js';
import { pMap } from './concurrency.js';

const DAY = 86_400_000;
/** A posting that starts this much later than the one before it is the job being put up again. */
const AGAIN_DAYS = 21;
/** Put up this often, a job "keeps coming back". */
const TOO_OFTEN = 3;
/** A posting counts as still up for this long after it was last seen. After that nobody knows. */
const FRESH_DAYS = 7;

/** The sources that read an employer's own board, where every job it has open is listed. */
const BOARDS = { greenhouse: fetchGreenhouse, ashby: fetchAshby, lever: fetchLever };
const OWN_SITES = Object.keys(BOARDS);
const isOwnSite = (posting) => OWN_SITES.includes(posting.source);

const batchesOf = function* batchesOf(items, size) {
  for (let i = 0; i < items.length; i += size) yield items.slice(i, i + size);
};
/** A date to the second, as the database keeps it: with the rest, a stored date looks later than itself. */
const toDate = (v) => {
  const d = v ? new Date(v) : null;
  return d && !Number.isNaN(d.getTime()) ? new Date(Math.floor(d.getTime() / 1000) * 1000) : null;
};

// --- the same job --------------------------------------------------------------------------------------

const plain = (text) => String(text ?? '').toLowerCase()
  .replace(/[–—]/g, '-')
  .replace(/\bsr\.?\b/g, 'senior')
  .replace(/[^a-z0-9()]+/g, ' ')
  .trim();

/** The same for every posting of one job: its title, and its company as src/company-names.js compares names. */
export function computeDedupHash(title, company) {
  const employer = nameKeys(company)[0]?.exact ?? plain(company).replace(/[()]/g, '').trim();
  return createHash('sha256').update(`${plain(title)}|${employer}`).digest('hex');
}

/** Jobs whose hash was cleared by a migration get a new one. */
async function fillHashes(p) {
  const [rows] = await p.query('SELECT id, title, company FROM jobs WHERE dedup_hash IS NULL');
  for (const batch of batchesOf(rows, 1000)) {
    await p.query(
      `UPDATE jobs j JOIN JSON_TABLE(?, '$[*]' COLUMNS (id BIGINT UNSIGNED PATH '$[0]', hash CHAR(64) PATH '$[1]')) t ON t.id = j.id SET j.dedup_hash = t.hash`,
      [JSON.stringify(batch.map((r) => [r.id, computeDedupHash(r.title, r.company)]))]
    );
  }
}

// --- saving what a run fetched --------------------------------------------------------------------------

const keyOf = (source, externalId) => `${source} ${externalId}`;
/** When a posting went up. Some sites only say about when, and that is no date to sort jobs by: see upSince. */
const putUpAt = (job) => toDate(job.upSince ?? job.postedAt);

const JOB_COLS = `j.id, j.source, j.external_id, j.title, j.location, j.posted_at, j.first_seen_at, j.application_status,
  COALESCE(CHAR_LENGTH(j.description), 0) AS chars, EXISTS (SELECT 1 FROM application_kits k WHERE k.job_id = j.id) AS has_kit`;

/** The fetched postings that were seen before: { known: key → { postingId, job }, jobs: id → job }. */
async function knownPostings(p, fetched) {
  const known = new Map();
  const jobs = new Map(); // one object per job, so what changes for one posting counts for the next
  for (const batch of batchesOf(fetched, 1000)) {
    const [rows] = await p.query(
      `SELECT jp.id AS posting_id, jp.source AS on_source, jp.external_id AS on_id, ${JOB_COLS}
       FROM job_postings jp JOIN jobs j ON j.id = jp.job_id WHERE (jp.source, jp.external_id) IN (?)`,
      [batch.map((j) => [j.source, String(j.externalId)])]
    );
    for (const r of rows) {
      if (!jobs.has(r.id)) jobs.set(r.id, r);
      known.set(keyOf(r.on_source, r.on_id), { postingId: r.posting_id, job: jobs.get(r.id) });
    }
  }
  return { known, jobs };
}

/** What is read from a posting's text and fields, as columns of the jobs table. */
function columnsOf(j) {
  return {
    source: j.source,
    external_id: String(j.externalId),
    title: j.title.slice(0, 500),
    company: j.company?.slice(0, 255) ?? null,
    location: j.location?.slice(0, 255) ?? null,
    url: j.url ?? '',
    tags: JSON.stringify(j.tags ?? []),
    description: j.description ?? null,
    posted_at: toDate(j.postedAt),
    ...factsOf(j),
  };
}

/** When a posting was there: now, unless it comes from an email, which only knows about the day it was sent. */
const seenAt = (job) => toDate(job.seenAt) ?? toDate(new Date());

const addPosting = (p, jobId, j) => p.execute(
  'INSERT IGNORE INTO job_postings (job_id, source, external_id, url, location, posted_at, last_seen_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
  [jobId, j.source, String(j.externalId), j.url ?? '', j.location?.slice(0, 255) ?? null, putUpAt(j), seenAt(j)]
);

const startOf = (row) => toDate(row.posted_at) ?? toDate(row.first_seen_at);

/** You haven't done anything with the job yet, and this posting of it went up weeks after the one it is shown as. */
function isPutUpAgain(row, j) {
  if (row.application_status !== 'new' || Number(row.has_kit)) return false;
  if (row.source === j.source && row.external_id === String(j.externalId)) return false;
  return (putUpAt(j) ?? new Date()) - startOf(row) >= AGAIN_DAYS * DAY;
}

/**
 * Show a job as its new posting, and let the run look at it as if it were new. Its score stays when the
 * posting still says the same.
 */
async function putUpAgain(p, row, j) {
  const [[old]] = await p.query('SELECT description, location, tags FROM jobs WHERE id = ?', [row.id]);
  const cols = columnsOf((j.description?.length ?? 0) < THIN_CHARS && row.chars >= THIN_CHARS ? { ...j, description: old.description } : j);
  const isSame = cols.description === old.description && cols.location === old.location;
  await p.query(
    `UPDATE jobs SET ?, first_seen_at = NOW()${isSame ? '' : ", filter_status = 'pending', filter_reason = NULL, embedding = NULL, embedding_similarity = NULL"} WHERE id = ?`,
    [cols, row.id]
  );
  if (!isSame) await p.execute('DELETE FROM scored_jobs WHERE job_id = ?', [row.id]);
  Object.assign(row, { source: cols.source, external_id: cols.external_id, posted_at: cols.posted_at, first_seen_at: new Date(), chars: cols.description?.length ?? 0 });
}

/**
 * Save what the sources brought. A posting of a job that is already there is added to that job, and one
 * seen before is noted as still up. Returns how many jobs are new, how many were put up again, how many
 * posting dates were corrected and how many jobs got their text from another source.
 */
export async function saveJobs(fetched) {
  const out = { inserted: 0, again: 0, datesCorrected: 0, textsAdded: 0 };
  if (!fetched.length) return out;
  const p = await getDb();
  await fillHashes(p);
  const { known, jobs } = await knownPostings(p, fetched);
  const stillUp = [];
  const sentFacts = [];

  for (const j of fetched) {
    const key = keyOf(j.source, j.externalId);
    const before = known.get(key);
    if (before) {
      if (!before.postingId) continue; // the same posting twice in one run
      stillUp.push([before.postingId, j]);
      if (before.job.source === j.source && before.job.external_id === String(j.externalId)) sentFacts.push([before.job.id, j]);
      // Keep the earliest date. A site may show a newer one when the employer edits a posting or pays for it again.
      const isShown = before.job.source === j.source && before.job.external_id === String(j.externalId);
      const at = toDate(j.postedAt);
      if (isShown && at && (!before.job.posted_at || at < toDate(before.job.posted_at))) {
        await p.execute('UPDATE jobs SET posted_at = ? WHERE id = ?', [at, before.job.id]);
        before.job.posted_at = at;
        out.datesCorrected += 1;
      }
      if (isPutUpAgain(before.job, j)) {
        await putUpAgain(p, before.job, j);
        out.again += 1;
      }
      continue;
    }
    known.set(key, {});

    const hash = computeDedupHash(j.title, j.company);
    const [[found]] = await p.query(`SELECT ${JOB_COLS} FROM jobs j WHERE j.dedup_hash = ? ORDER BY (j.application_status <> 'new') DESC, has_kit DESC, j.id LIMIT 1`, [hash]);
    if (found) {
      if (!jobs.has(found.id)) jobs.set(found.id, found);
      const same = jobs.get(found.id);
      await addPosting(p, same.id, j);
      if (isPutUpAgain(same, j)) {
        await putUpAgain(p, same, j);
        out.again += 1;
      } else if (same.chars < THIN_CHARS && (j.description?.length ?? 0) >= THIN_CHARS) {
        await updateJobDescription(same, j.description); // it came without its text, and this source has it
        out.textsAdded += 1;
      }
      continue;
    }

    const [result] = await p.query('INSERT IGNORE INTO jobs SET ?', [{ ...columnsOf(j), dedup_hash: hash }]);
    if (!result.affectedRows) continue;
    await addPosting(p, result.insertId, j);
    out.inserted += 1;
  }

  await markUp(p, stillUp);
  await keepSentFacts(p, sentFacts);
  return out;
}

/** What a source says outright counts for more than what was read from the text: [[job id, the job as its site has it]]. */
async function keepSentFacts(p, jobs) {
  const rows = jobs.filter(([, j]) => j.workMode || j.pay?.min > 0).map(([id, j]) => {
    const { salary_min_usd: lo, salary_max_usd: hi, salary_currency: cur, salary_period: per } = j.pay?.min > 0 ? factsOf(j) : {};
    return [id, j.workMode ?? null, lo ?? null, hi ?? null, cur ?? null, per ?? null];
  });
  for (const batch of batchesOf(rows, 1000)) {
    await p.query(
      `UPDATE jobs j JOIN JSON_TABLE(?, '$[*]' COLUMNS (id BIGINT UNSIGNED PATH '$[0]', mode VARCHAR(16) PATH '$[1]', lo INT PATH '$[2]', hi INT PATH '$[3]',
         cur VARCHAR(8) PATH '$[4]', per VARCHAR(16) PATH '$[5]')) t ON t.id = j.id
       SET j.work_mode = COALESCE(t.mode, j.work_mode), j.salary_min_usd = COALESCE(t.lo, j.salary_min_usd), j.salary_max_usd = IF(t.lo IS NULL, j.salary_max_usd, t.hi),
           j.salary_currency = IF(t.lo IS NULL, j.salary_currency, t.cur), j.salary_period = IF(t.lo IS NULL, j.salary_period, t.per)`,
      [JSON.stringify(batch)]
    );
  }
}

/** These postings are up: [[posting id, the job as its site has it]]. One that closed after it was seen stays closed. */
async function markUp(p, postings) {
  for (const batch of batchesOf(postings, 1000)) {
    await p.query(
      `UPDATE job_postings jp JOIN JSON_TABLE(?, '$[*]' COLUMNS (id BIGINT UNSIGNED PATH '$[0]', location VARCHAR(255) PATH '$[1]', at DATETIME PATH '$[2]', seen DATETIME PATH '$[3]')) t ON t.id = jp.id
       SET jp.gone_at = IF(t.seen > jp.gone_at, NULL, jp.gone_at), jp.last_seen_at = GREATEST(jp.last_seen_at, t.seen), jp.location = COALESCE(t.location, jp.location),
           jp.posted_at = LEAST(COALESCE(jp.posted_at, t.at), COALESCE(t.at, jp.posted_at))`,
      [JSON.stringify(batch.map(([id, j]) => [id, j.location?.slice(0, 255) ?? null, putUpAt(j)?.toISOString() ?? null, seenAt(j).toISOString()]))]
    );
  }
}

/**
 * Read the jobs again that an older version of Navlen read. Returns how many changed. The recent ones that were
 * filtered out with the old facts are filtered again.
 */
export async function rereadFacts() {
  const p = await getDb();
  let changed = 0;
  const again = [];
  for (let last = 0; ;) {
    const [rows] = await p.query(
      `SELECT id, source, title, location, description, salary_min_usd, salary_max_usd, salary_currency, salary_period, visa_signal, work_mode, filter_status
       FROM jobs WHERE facts_reader < ? AND id > ? ORDER BY id LIMIT 500`,
      [READER, last]
    );
    if (!rows.length) break;
    last = rows.at(-1).id;
    const updates = rows.map((r) => {
      const facts = factsOf({ ...r, workMode: REMOTE_ONLY.includes(r.source) ? 'remote' : undefined });
      if (Object.keys(facts).some((k) => k !== 'facts_reader' && facts[k] !== r[k])) {
        changed += 1;
        if (r.filter_status === 'rejected') again.push(r.id);
      }
      return [r.id, facts.salary_min_usd, facts.salary_max_usd, facts.salary_currency, facts.salary_period, facts.visa_signal, facts.work_mode];
    });
    await p.query(
      `UPDATE jobs j JOIN JSON_TABLE(?, '$[*]' COLUMNS (id BIGINT UNSIGNED PATH '$[0]', lo INT PATH '$[1]', hi INT PATH '$[2]', cur VARCHAR(8) PATH '$[3]',
         per VARCHAR(16) PATH '$[4]', visa VARCHAR(32) PATH '$[5]', mode VARCHAR(16) PATH '$[6]')) t ON t.id = j.id
       SET j.salary_min_usd = t.lo, j.salary_max_usd = t.hi, j.salary_currency = t.cur, j.salary_period = t.per, j.visa_signal = t.visa, j.work_mode = t.mode, j.facts_reader = ?`,
      [JSON.stringify(updates), READER]
    );
  }
  if (again.length) await p.query(`UPDATE jobs j SET j.filter_status = 'pending', j.filter_reason = NULL WHERE j.id IN (?) AND ${newJobSql(1)}`, [again]);
  return changed;
}

// --- is it still there? -------------------------------------------------------------------------------

/** How Greenhouse, Ashby and Lever number a job: what is left of our id without the board's name. */
const NUMBER = /^(\d+|[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12})$/i;

// Words that say nothing about which job it is.
const COMMON = new Set(`senior sr junior jr staff principal lead head chief mid level associate intermediate software engineer engineering
  developer development manager full stack fullstack front frontend back backend end the a an and or of for to in at on with i ii iii iv remote hybrid`.split(/\s+/));
const wordsOf = (title, company) => {
  const theirs = new Set(plain(company).split(' '));
  return new Set(plain(title).replace(/[()]/g, ' ').split(/\s+/).filter((w) => w && !theirs.has(w)));
};
const isIn = (some, all) => [...some].every((w) => all.has(w));

/**
 * Whether a list of open jobs may have this one under another title. Titles differ from site to site
 * ("Engineer, Search" and "Senior Engineer - Search (Berlin)"), so it only says no when nothing comes close.
 */
export function mayBeListed(title, titles, company = '') {
  const mine = wordsOf(title, company);
  const own = [...mine].filter((w) => !COMMON.has(w));
  if (!own.length) return true;
  return titles.some((other) => {
    const theirs = wordsOf(other, company);
    if (isIn(theirs, mine) || isIn(mine, theirs)) return true;
    return own.filter((w) => theirs.has(w)).length / own.length >= 0.5;
  });
}

/**
 * Hold the stored postings against the boards that were just read: [{ board, openings }], where openings is
 * every job the employer has open. What isn't on the board any more is gone. A job that was found somewhere
 * else is looked up there too. Returns how many postings went since the last time.
 */
export async function compareWithBoards(listings) {
  const p = await getDb();
  let gone = 0;
  const boards = new Map();
  for (const { board, openings } of listings) {
    if (!openings.length) continue; // an employer without a single opening is more likely a board that has a problem
    for (const { exact } of nameKeys(board.company)) boards.set(exact, [...(boards.get(exact) ?? []), ...openings]);
    const open = new Map(openings.map((o) => [String(o.externalId), o]));
    const [stored] = await p.query(
      'SELECT id, external_id, gone_at FROM job_postings WHERE source = ? AND LEFT(external_id, CHAR_LENGTH(?)) = ?',
      [board.ats, `${board.slug}-`, `${board.slug}-`]
    );
    const theirs = stored.filter((r) => NUMBER.test(r.external_id.slice(board.slug.length + 1))); // not those of a "notion-labs" for "notion"
    const there = theirs.filter((r) => open.has(r.external_id)).map((r) => [r.id, open.get(r.external_id)]);
    const left = theirs.filter((r) => !open.has(r.external_id) && !r.gone_at).map((r) => r.id);
    if (there.length) await markUp(p, there);
    if (left.length) await p.query('UPDATE job_postings SET gone_at = NOW() WHERE id IN (?)', [left]);
    gone += left.length;
  }

  // The jobs that came from another site, at an employer whose board was read.
  const [others] = await p.query(
    `SELECT j.id, j.title, j.company FROM jobs j
     WHERE j.application_status IN ('new', 'interested') AND j.filter_status <> 'rejected' AND j.company IS NOT NULL
       AND j.source <> 'hackernews' -- its titles are the first line of a comment
       AND NOT EXISTS (SELECT 1 FROM job_postings jp WHERE jp.job_id = j.id AND jp.source IN (?))`,
    [OWN_SITES]
  );
  const looked = [];
  const missing = [0];
  for (const job of others) {
    if (isRecruiter(job.company)) continue;
    const openings = nameKeys(job.company).map((k) => boards.get(k.exact)).find(Boolean);
    if (!openings) continue;
    looked.push(job.id);
    const same = openings.filter((o) => plain(o.title) === plain(job.title));
    for (const o of same) await addPosting(p, job.id, o);
    if (!same.length && !mayBeListed(job.title, openings.map((o) => o.title), job.company)) missing.push(job.id);
  }
  if (looked.length) await p.query('UPDATE jobs SET not_on_own_site = (id IN (?)) WHERE id IN (?)', [missing, looked]);
  return gone;
}

/**
 * The sites whose own page says that a job is closed, and how. With any of them, a page that isn't there
 * any more says it too. `isClosed` gets the page's text and the address it led to.
 */
const PAGES = {
  arbeitnow: { hosts: ['arbeitnow.com', 'arbeitnow.fr', 'arbeitnow.nl', 'arbeitnow.ch', 'arbeitnow.co.uk'] }, // it leads to its site in the job's country
  remotive: { hosts: ['remotive.com'] },
  ycombinator: { hosts: ['ycombinator.com'] },
  remoteok: { hosts: ['remoteok.com'], isClosed: (text) => /class="job-unavailable"/.test(text) },
  himalayas: { hosts: ['himalayas.app'], pageOf: (url) => url.replace('himalayas.app/companies/', 'himalayas.app/jobs/api/companies/') }, // the page itself is there for ever
  weworkremotely: { hosts: ['weworkremotely.com'], isClosed: (_text, url) => new URL(url).pathname === '/' },
};
const isOn = (hosts) => (url) => {
  const { protocol, hostname } = new URL(url);
  return protocol === 'https:' && hosts.some((h) => hostname === h || hostname.endsWith(`.${h}`));
};

/** Whether a posting is closed, or null when its site doesn't say. */
async function isClosed({ source, external_id: id, url }) {
  if (source === 'linkedin' || source === 'linkedin_alerts') return (await readLinkedInJob(id)).closed;
  const { hosts, isClosed: says = () => false, pageOf = (page) => page } = PAGES[source];
  try {
    const page = await request(pageOf(url), { as: 'text', retries: 1, allow: isOn(hosts), headers: { Accept: 'text/html' } });
    return says(page.body, page.url);
  } catch (e) {
    if (e.status === 404 || e.status === 410) return true;
    throw e;
  }
}

/** LinkedIn numbers its jobs, so its search and its alerts mean the same posting by the same number. */
const ON_LINKEDIN = ['linkedin', 'linkedin_alerts'];
const alsoAs = (source) => (ON_LINKEDIN.includes(source) ? ON_LINKEDIN : [source]);
const LINKEDIN_PAUSE_MS = 3000;

/**
 * Open the page of each of these jobs' postings that the run didn't come across, where the site says
 * whether a job is closed. LinkedIn's pages only when they may be read. One that was seen in the last `minutes`
 * isn't opened again. Returns { asked, gone }.
 */
export async function checkPages(jobIds, { readsLinkedIn = false, limit = 60, minutes = 12 * 60 } = {}) {
  const sites = [...Object.keys(PAGES), ...(readsLinkedIn ? ON_LINKEDIN : [])];
  if (!jobIds.length) return { asked: 0, gone: 0 };
  const p = await getDb();
  const [found] = await p.query(
    `SELECT jp.id, jp.source, jp.external_id, jp.url FROM job_postings jp
     WHERE jp.job_id IN (?) AND jp.source IN (?) AND jp.gone_at IS NULL
       AND GREATEST(jp.last_seen_at, COALESCE(jp.checked_at, jp.last_seen_at)) < NOW() - INTERVAL ? MINUTE
       AND NOT EXISTS (SELECT 1 FROM job_postings own WHERE own.job_id = jp.job_id AND own.source IN (?))
     ORDER BY jp.checked_at IS NOT NULL, jp.checked_at, FIELD(jp.job_id, ?) LIMIT ? -- one that never answers doesn't hold up the rest`,
    [jobIds, sites, minutes, OWN_SITES, jobIds, limit]
  );
  const rows = [...new Map(found.map((r) => [keyOf(alsoAs(r.source)[0], r.external_id), r])).values()];
  const out = { asked: 0, gone: 0 };
  const ask = async (r) => {
    const note = (column) => p.query('UPDATE job_postings SET ?? = NOW() WHERE source IN (?) AND external_id = ?', [column, alsoAs(r.source), r.external_id]);
    await note('checked_at');
    const closed = await isClosed(r);
    if (closed == null) return;
    out.asked += 1;
    if (closed) out.gone += 1;
    await note(closed ? 'gone_at' : 'last_seen_at');
  };
  const onLinkedIn = rows.filter((r) => ON_LINKEDIN.includes(r.source));
  await Promise.all([
    pMap(rows.filter((r) => !onLinkedIn.includes(r)), ask, 3), // one that doesn't answer is asked again half a day later
    (async () => {
      let refused = 0;
      for (const [i, r] of onLinkedIn.entries()) {
        if (i) await sleep(LINKEDIN_PAUSE_MS);
        try { await ask(r); refused = 0; } catch (e) {
          if (e instanceof HttpError && e.status === 429 && ++refused > 1) return; // enough for today
        }
      }
    })(),
  ]);
  return out;
}

/** Note that a posting turned out to be closed while its text was read. */
export async function noteClosed({ source, externalId }) {
  const p = await getDb();
  await p.query('UPDATE job_postings SET gone_at = NOW() WHERE source IN (?) AND external_id = ?', [alsoAs(source), String(externalId)]);
}

/** A job that was seen this recently isn't looked up again when you set out for it. */
const FRESH_MINUTES = 60;

/**
 * Look one job up again where it is listed, because you are about to apply: on the employer's own board, or on
 * the pages of the sites that say whether a job is closed. Returns whether that changed what is known about it.
 */
export async function checkAgain(jobId, { readsLinkedIn = false } = {}) {
  const p = await getDb();
  const [[own]] = await p.query(
    `SELECT source, external_id FROM job_postings
     WHERE job_id = ? AND source IN (?) AND gone_at IS NULL AND last_seen_at < NOW() - INTERVAL ? MINUTE LIMIT 1`,
    [jobId, OWN_SITES, FRESH_MINUTES]
  );
  const board = own && (await listCompanyBoards()).find((b) => b.ats === own.source
    && own.external_id.startsWith(`${b.slug}-`) && NUMBER.test(own.external_id.slice(b.slug.length + 1)));
  if (board) await compareWithBoards((await BOARDS[own.source]({ boards: [board] })).listings);
  else await checkPages([jobId], { readsLinkedIn, minutes: FRESH_MINUTES });
  return (await judgeJobs([jobId])).changed > 0;
}

// --- what that says about the job ------------------------------------------------------------------------

const NAMES = {
  linkedin: 'LinkedIn', linkedin_alerts: 'LinkedIn', arbeitnow: 'Arbeitnow', remotive: 'Remotive', remoteok: 'Remote OK',
  weworkremotely: 'We Work Remotely', himalayas: 'Himalayas', ycombinator: 'Y Combinator', indeed_alerts: 'Indeed',
};
const startedAt = (posting) => toDate(posting.postedAt) ?? toDate(posting.firstSeenAt);
const monthOf = (d) => d.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });

/** "10 weeks", "7 months", "a year". */
function spanText(days) {
  if (days < 75) return `${Math.round(days / 7)} weeks`;
  const months = Math.round(days / 30.4);
  if (months < 12) return `${months} months`;
  const years = Math.round(months / 12);
  return years === 1 ? 'a year' : `${years} years`;
}

/** The times a job was put up on one site, as the first posting of each time. */
function roundsOf(postings) {
  const rounds = [];
  for (const at of postings.map(startedAt).sort((a, b) => a - b)) {
    if (!rounds.length || at - rounds.at(-1) >= AGAIN_DAYS * DAY) rounds.push(at);
  }
  return rounds;
}

/**
 * What a job's postings say: { state, short, lines: [{ text, url }], url, site, others }.
 *   state   'gone', 'doubt', 'open' (it is on the employer's own site), or null with nothing to say
 *   short   the same in a few words, for the map. Empty unless there is something to look out for
 *   url     where to go for it: the posting it is shown as, or one that is still there when that is gone. `site` is its source
 *   others  the other places it is on: [{ source, url }]
 * `job` is { source, externalId, company, location, url, notOnOwnSite }; a posting is { source, externalId,
 * url, location, postedAt, firstSeenAt, lastSeenAt, goneAt }. `anywhere` is { words, home }: the job's place is far
 * from where you live, but its text has these words about hiring everywhere.
 */
export function judge(job, postings, { now = new Date(), oldDays = 120, anywhere = null } = {}) {
  const company = job.company || 'the employer';
  const theirs = `${company}${/s$/i.test(company) ? "'" : "'s"}`;
  const place = (s) => plain(s);
  const shown = postings.find((x) => x.source === job.source && x.externalId === job.externalId);
  // Each site writes a city its own way, so only postings of the same site can be told apart by it.
  const here = (x) => x.source !== job.source || !x.location || !job.location || place(x.location) === place(job.location);
  const isUp = (x) => !x.goneAt && now - toDate(x.lastSeenAt) < FRESH_DAYS * DAY;
  const own = postings.filter(isOwnSite);
  const ownHere = own.filter(here);
  const ownOpen = ownHere.find(isUp);
  const elsewhere = own.find((x) => isUp(x) && !here(x));
  const up = postings.filter((x) => here(x) && isUp(x));
  const closed = postings.find((x) => here(x) && x.goneAt && NAMES[x.source]);

  const signs = []; // [short, text, url]
  let state = null;
  if (ownHere.length && ownHere.every((x) => x.goneAt)) {
    state = 'gone';
    const still = up.map((x) => NAMES[x.source]).find(Boolean);
    signs.push(['No longer open', `Gone from ${theirs} own site${still ? `, though ${still} still shows it` : ''}`]);
    if (elsewhere) signs.push(['', `The same job is open in ${elsewhere.location}`, elsewhere.url]);
  } else if (!ownHere.length && closed && !up.length) {
    state = 'gone';
    signs.push(['No longer open', `Closed, says ${NAMES[closed.source]}`]);
  } else {
    if (anywhere) signs.push(['Ask where they hire', `It's for ${job.location.length > 40 ? 'other places' : `"${job.location}"`}, but the text says "${anywhere.words}". Ask them whether that includes ${anywhere.home}`]);
    if (job.notOnOwnSite && !ownHere.length) signs.push(['Not on their own site', `Not on ${theirs} own site under this title`]);
    const bySite = [...Map.groupBy(postings.filter(here), (x) => x.source).values()].map(roundsOf);
    const rounds = bySite.sort((a, b) => b.length - a.length)[0] ?? [];
    const since = Math.min(...up.map(startedAt));
    const days = (now - since) / DAY;
    if (rounds.length >= TOO_OFTEN) signs.push(['Keeps coming back', `Put up ${rounds.length} times since ${monthOf(rounds[0])}`]);
    else if (days >= oldDays) signs.push([`Open for ${spanText(days)}`, `Open for ${spanText(days)}`]);
    if (signs.length) state = 'doubt';
    else if (ownOpen) state = 'open';
    if (rounds.length === 2 && days < oldDays) signs.push(['', `Put up before, in ${monthOf(rounds[0])}`]);
    if (ownOpen) signs.push(['', `Open on ${theirs} own site`, ownOpen.url]);
  }
  const instead = shown?.goneAt ? ownOpen ?? up[0] : null;
  const url = instead?.url ?? job.url;
  const others = [...new Map(postings.filter((x) => !x.goneAt && x.url !== url && x.source !== (instead ?? job).source).map((x) => [NAMES[x.source] ?? x.source, { source: x.source, url: x.url }])).values()];
  return { state, short: signs[0]?.[0] ?? '', lines: signs.map(([, text, link]) => ({ text, url: link ?? null })), url, site: (instead ?? job).source, others };
}

/** What the postings of these jobs say (see judge). Jobs are rows of the jobs table: job id → the answer. */
export async function postingsOf(rows) {
  const out = new Map();
  if (!rows.length) return out;
  const p = await getDb();
  const { 'postings.oldDays': oldDays } = await loadSettings();
  const found = new Map();
  for (const batch of batchesOf(rows.map((r) => r.id), 1000)) {
    const [some] = await p.query('SELECT job_id, source, external_id, url, location, posted_at, first_seen_at, last_seen_at, gone_at FROM job_postings WHERE job_id IN (?) ORDER BY id', [batch]);
    for (const r of some) {
      const posting = { source: r.source, externalId: r.external_id, url: r.url, location: r.location, postedAt: r.posted_at, firstSeenAt: r.first_seen_at, lastSeenAt: r.last_seen_at, goneAt: r.gone_at };
      if (!found.has(r.job_id)) found.set(r.job_id, []);
      found.get(r.job_id).push(posting);
    }
  }
  const said = await sayingAnywhere(p, rows);
  for (const r of rows) {
    const job = { source: r.source, externalId: r.external_id, company: r.company, location: r.location, url: r.url, notOnOwnSite: !!r.not_on_own_site };
    out.set(r.id, judge(job, found.get(r.id) ?? [], { oldDays, anywhere: said.get(r.id) }));
  }
  return out;
}

/** The remote jobs for people somewhere else whose text says that they hire everywhere: job id → { words, home }. */
async function sayingAnywhere(p, rows) {
  const { homeCountry: home, homeCountryCities: cities } = await loadProfile();
  const isFar = (location, workMode) => !!remoteElsewhere({ location, workMode }, home, cities);
  const far = rows.filter((r) => isFar(r.location, 'remote')).map((r) => r.id);
  const out = new Map();
  for (const batch of batchesOf(far, 1000)) {
    const [some] = await p.query(
      `SELECT id, location, work_mode, description FROM jobs WHERE id IN (?) AND (work_mode = 'remote' OR location LIKE '%remote%')
         AND description REGEXP 'globally|worldwide|internationally|anywhere|over the world|around the world|across the (globe|world)'`,
      [batch]
    );
    for (const r of some) {
      const words = isFar(r.location, r.work_mode) && saysAnywhere(r.description);
      if (words) out.set(r.id, { words, home });
    }
  }
  return out;
}

/**
 * Store what each job's postings say now, for the filters and for the steps of a run that cost AI calls.
 * Returns { gone, doubt }: for how many of the jobs you could still apply to, and how many have `changed`.
 * With `ids` it looks at those jobs only.
 */
export async function judgeJobs(ids = null) {
  const p = await getDb();
  const [rows] = await p.query(
    `SELECT j.id, j.source, j.external_id, j.company, j.location, j.url, j.not_on_own_site, j.posting_state, j.application_status FROM jobs j
     WHERE ${ids ? 'j.id IN (?)' : "j.filter_status <> 'rejected' OR j.application_status <> 'new' OR j.posting_state IS NOT NULL"}`,
    [ids]
  );
  const verdicts = await postingsOf(rows);
  const changed = rows.map((r) => [r.id, verdicts.get(r.id).state, r.posting_state]).filter(([, now, before]) => now !== before);
  for (const batch of batchesOf(changed, 1000)) {
    await p.query(
      `UPDATE jobs j JOIN JSON_TABLE(?, '$[*]' COLUMNS (id BIGINT UNSIGNED PATH '$[0]', state VARCHAR(10) PATH '$[1]')) t ON t.id = j.id SET j.posting_state = t.state`,
      [JSON.stringify(batch)]
    );
  }
  const count = (state) => rows.filter((r) => ['new', 'interested'].includes(r.application_status) && verdicts.get(r.id).state === state).length;
  return { gone: count('gone'), doubt: count('doubt'), changed: changed.length };
}
