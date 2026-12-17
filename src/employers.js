// Who is behind a job? Two questions about every company: does it hire people where you live, and is there
// any sign of it besides the posting. Answered from what Navlen has anyway: all the postings it has read from
// that company, the employers' own boards, the official sponsor lists, and Remote in Tech's list of remote
// companies. No AI, and no stars: it says what it saw and where. Not being on any list proves nothing, so
// that is said as "couldn't confirm".
//
// Like the sponsor lists, the list is downloaded whole and searched here: nobody learns which companies you
// look at. That is also why no register is asked about them one by one.
import { getDb } from './db.js';
import { loadProfile } from './candidate.js';
import { isRecruiter, nameKeys } from './company-names.js';
import { countryCode, inRegion, remoteReach, saysAnywhere } from './regions.js';
import { SPONSOR_LISTS } from './sponsor-lists.js';
import { SITE_LABEL } from './sources/weworkremotely.js';
import { request } from './http.js';
import { unzip } from './unzip.js';

const LIST_PAGE = 'https://remoteintech.company/companies/';
const LIST_FILE = 'https://codeload.github.com/remoteintech/remote-jobs/zip/refs/heads/main';
const LIST_DAYS = 7;

const inBatches = function* inBatches(items, size) {
  for (let i = 0; i < items.length; i += size) yield items.slice(i, i + size);
};

// --- the list of remote companies -----------------------------------------------------------------------

/** One company's page on the list: its name, where it hires, how remote it is and its address there. Null without a name. */
export function readListed(markdown) {
  const head = /^---\r?\n([\s\S]*?)\r?\n---/.exec(markdown)?.[1] ?? '';
  const value = (key) => new RegExp(`^${key}:[ \\t]*["']?(.*?)["']?[ \\t]*$`, 'm').exec(head)?.[1] || null;
  const name = value('title');
  return name ? { name, slug: value('slug'), region: value('region'), policy: value('remote_policy') } : null;
}

async function storeListed(companies) {
  const conn = await (await getDb()).getConnection();
  try {
    await conn.beginTransaction();
    await conn.query('DELETE FROM remote_companies');
    const rows = companies.flatMap((c) => nameKeys(c.name).map(({ exact }) => [exact.slice(0, 120), c.name.slice(0, 255), c.slug?.slice(0, 160) ?? null, c.region?.slice(0, 30) ?? null, c.policy?.slice(0, 30) ?? null]));
    for (const batch of inBatches(rows, 1000)) await conn.query('INSERT IGNORE INTO remote_companies (name_key, name, slug, region, policy) VALUES ?', [batch]);
    await conn.commit();
  } catch (e) {
    await conn.rollback();
    throw e;
  } finally {
    conn.release();
  }
}

/** Download the list when it is a week old. One that can't be read stays as it was. Returns how many companies came, or null when it wasn't due. */
export async function refreshRemoteCompanies({ all = false } = {}) {
  const p = await getDb();
  const [[{ age }]] = await p.query('SELECT TIMESTAMPDIFF(HOUR, MAX(loaded_at), NOW()) AS age FROM remote_companies');
  if (!all && age != null && Number(age) < LIST_DAYS * 24 - 12) return null;
  const files = unzip((await request(LIST_FILE, { as: 'bytes', timeoutMs: 120_000 })).body, 'the list of remote companies');
  const companies = [...files].filter(([name]) => /^[^/]+\/src\/companies\/[^/]+\.md$/.test(name)).map(([, read]) => readListed(read())).filter(Boolean);
  if (companies.length < 300) throw new Error(`it came with only ${companies.length} companies, so something is wrong with it`);
  await storeListed(companies);
  return companies.length;
}
export { storeListed as storeRemoteCompanies };

// --- what a company's postings say ------------------------------------------------------------------------

const HIDDEN = /^\W*(?:confidential|undisclosed|anonymous|stealth|hidden|private (?:company|employer)|name withheld|n\/?a)\b/i;
const FOR_OTHERS = /\bon behalf of (?:a|an|our|one of our) (?:\w+ )?(?:partner|client)s?\b|(?:^|[.!\n])\s*our client(?:,| is\b| a\b| an\b)/i;

/** Whom one posting is for, like remoteReach, by what the employer says and not by what a site calls every job. */
export function reachOf(posting, home, homeCities = []) {
  const isLabel = posting.source === 'weworkremotely' && posting.location === SITE_LABEL;
  return isLabel ? 'unclear' : remoteReach(posting, home, homeCities);
}

/**
 * What all of a company's postings say together: how many were remote, and whom those are for. `says` are its
 * own words about hiring everywhere. `kind` is 'hidden' when it keeps its name back, or 'recruiter'.
 */
export function readPostings(company, postings, { home, homeCities = [] }) {
  const out = { kind: null, remote: 0, home: 0, anywhere: 0, elsewhere: 0, says: null };
  const forOthers = postings.filter((x) => FOR_OTHERS.test(x.description ?? '')).length;
  if (HIDDEN.test(company)) out.kind = 'hidden';
  else if (isRecruiter(company) || forOthers * 2 > postings.length) out.kind = 'recruiter';
  for (const x of postings) {
    const reach = reachOf(x, home, homeCities);
    if (!reach) continue;
    out.remote += 1;
    if (reach !== 'unclear') out[reach] += 1;
    out.says ??= saysAnywhere(x.description);
  }
  return out;
}

/**
 * Whether a company hires people where you live: 'yes', 'no', or null when that isn't clear. What its own
 * postings say counts for more than the list, which volunteers keep.
 */
export function hiresHere({ kind, remote, home, anywhere, elsewhere, says }, listed, homeCode) {
  if (kind) return null; // those are other companies' jobs
  if (home || anywhere || (says && elsewhere < remote)) return 'yes';
  const region = listed?.region;
  // A company with offices is listed as worldwide for having them all over the world. So it takes a remote job, too.
  if (region === 'worldwide') return remote && !elsewhere && /^(?:fully-remote|remote-first)$/.test(listed.policy ?? '') ? 'yes' : null;
  const isListedElsewhere = !!homeCode && !!region && inRegion(homeCode, region) === false;
  if ((elsewhere >= 2 && elsewhere * 2 >= remote) || (isListedElsewhere && elsewhere)) return 'no';
  return null;
}

// --- every company ----------------------------------------------------------------------------------------

/** The page of an employer's own board, out of one of its postings there, or null. */
export function boardPage(source, externalId) {
  const slug = /^(.+?)-(?:\d+|[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/i.exec(externalId)?.[1];
  const at = { greenhouse: 'https://boards.greenhouse.io/', ashby: 'https://jobs.ashbyhq.com/', lever: 'https://jobs.lever.co/' }[source];
  return slug && at ? at + encodeURIComponent(slug) : null;
}

/**
 * Look at every company again, and keep what was found (company_checks). The spellings of one name, like
 * "Reddit" and "Reddit, Inc.", are one company. Returns { companies, hires, known }.
 */
export async function checkCompanies() {
  const p = await getDb();
  const { homeCountry: home, homeCountryCities: homeCities } = await loadProfile();
  const homeCode = countryCode(home);
  const [jobs] = await p.query(
    `SELECT LOWER(TRIM(company)) AS spelling, company, source, location, work_mode AS workMode, description FROM jobs WHERE TRIM(COALESCE(company, '')) <> ''`
  );
  // Some sites add the language of the posting: "Northlight - English".
  const keyOf = (company) => nameKeys(company.replace(/\s+-\s+(?:English|German|Deutsch)$/i, ''))[0]?.exact.slice(0, 120) ?? null;
  const companies = Map.groupBy(jobs, (j) => keyOf(j.company) ?? j.spelling);

  const [boards] = await p.query(
    `SELECT j.company, MIN(jp.source) AS source, MIN(jp.external_id) AS id FROM job_postings jp JOIN jobs j ON j.id = jp.job_id
     WHERE jp.source IN ('greenhouse', 'ashby', 'lever') GROUP BY j.company, jp.source`
  );
  const board = new Map(boards.map((b) => [keyOf(b.company), { url: boardPage(b.source, b.id) }]));
  const [listed] = await p.query('SELECT name_key, name, slug, region, policy FROM remote_companies');
  const onList = new Map(listed.map((r) => [r.name_key, { name: r.name, slug: r.slug, region: r.region, policy: r.policy }]));
  const registered = new Map();
  for (const keys of inBatches([...companies.keys()], 1000)) {
    const [rows] = await p.query('SELECT name_key, list, name FROM sponsor_employers WHERE name_key IN (?)', [keys]);
    for (const r of rows) registered.set(r.name_key, [...(registered.get(r.name_key) ?? []), { list: r.list, name: r.name }]);
  }

  const rows = [];
  const out = { companies: 0, hires: 0, known: 0 };
  for (const [key, postings] of companies) {
    const facts = { ...readPostings(postings[0].company, postings, { home, homeCities }), board: board.get(key) ?? null, listed: onList.get(key) ?? null, registers: registered.get(key) ?? [] };
    const hires = hiresHere(facts, facts.listed, homeCode);
    // Nobody knows who is behind a hidden name, whatever company is called "Confidential" somewhere.
    const known = facts.kind !== 'hidden' && !!(facts.board || facts.listed || facts.registers.length);
    out.companies += 1;
    if (hires === 'yes') out.hires += 1;
    if (known) out.known += 1;
    for (const spelling of new Set(postings.map((j) => j.spelling))) rows.push([spelling, hires, known, JSON.stringify(facts)]);
  }

  const conn = await p.getConnection();
  try {
    await conn.beginTransaction();
    await conn.query('DELETE FROM company_checks');
    for (const batch of inBatches(rows, 1000)) await conn.query('INSERT IGNORE INTO company_checks (company_key, hires, known, facts) VALUES ?', [batch]);
    await conn.commit();
  } catch (e) {
    await conn.rollback();
    throw e;
  } finally {
    conn.release();
  }
  return out;
}

// --- in words ------------------------------------------------------------------------------------------------

const REGION_NAMES = { americas: 'in the Americas', europe: 'in Europe', 'americas-europe': 'in the Americas and Europe', 'asia-pacific': 'in Asia and the Pacific' };
const plural = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;

/** Where a company hires, as sentences: [{ text, url }]. `seen` are the remote jobs Navlen has seen of it. */
export function remoteLines({ kind, remote, home, anywhere, elsewhere, says, listed }, hires, country) {
  if (kind) return [];
  const lines = [];
  const seen = `the ${plural(remote, 'remote job')} Navlen has seen`;
  const some = (n) => (n === remote ? `all ${n} remote jobs Navlen has seen` : `${n} of ${seen}`);
  const others = elsewhere ? `, ${elsewhere} only to people elsewhere` : '';
  const only = 'The one remote job Navlen has seen'; // which says little about the company
  if (remote === 1 && (home || anywhere)) lines.push({ text: home ? `${only} names ${country}` : `${only} is open to anyone` });
  else if (home) lines.push({ text: `Hires in ${country}: ${some(home)} ${home === 1 ? 'names' : 'name'} it` });
  else if (anywhere) lines.push({ text: `${anywhere >= elsewhere ? 'Hires worldwide' : 'Hires worldwide for some jobs'}: ${some(anywhere)} ${anywhere === 1 ? 'is' : 'are'} open to anyone${others}` });
  else if (says && elsewhere < remote) lines.push({ text: `Hires worldwide, by its own words: "${says}"${elsewhere ? `. But ${elsewhere} of ${seen} ${elsewhere === 1 ? 'is' : 'are'} for people elsewhere` : ''}` });
  else if (elsewhere) lines.push({ text: remote === 1 ? `${only} is for people elsewhere` : elsewhere === remote ? `${some(elsewhere).replace(/^./, (c) => c.toUpperCase())} are for people elsewhere` : `${elsewhere} of ${seen} ${elsewhere === 1 ? 'is' : 'are'} for people elsewhere, and the ${remote - elsewhere === 1 ? "other one doesn't" : "rest don't"} say` });
  else if (remote) lines.push({ text: `${remote === 1 ? `${only} doesn't say` : `None of ${seen} says`} who can apply` });

  const page = listed?.slug ? `${LIST_PAGE}${encodeURIComponent(listed.slug)}/` : null;
  if (listed?.region === 'worldwide') lines.push({ text: 'Remote in Tech lists it as hiring worldwide', url: page });
  else if (REGION_NAMES[listed?.region]) lines.push({ text: `Remote in Tech lists it as hiring ${REGION_NAMES[listed.region]}`, url: page });
  return lines;
}

/** What shows that a company exists, as sentences: [{ text, url }]. */
export function companyLines({ kind, board, listed, registers = [] }, known) {
  if (kind === 'hidden') return [{ text: 'They keep their name back. Ask who they are before you send personal details' }];
  const lines = [];
  if (kind === 'recruiter') lines.push({ text: 'They fill jobs at other companies. Ask which one this is' });
  if (board) lines.push({ text: 'Has a careers page of its own', url: board.url });
  if (registers.length) {
    const { country, page } = SPONSOR_LISTS.find((l) => l.key === registers[0].list);
    lines.push({ text: `"${registers[0].name}" is on an official list of employers in ${/^(Neth|United)/.test(country) ? 'the ' : ''}${country}`, url: page });
  }
  if (listed && !board && !registers.length) lines.push({ text: "On Remote in Tech's list of remote companies", url: listed.slug ? `${LIST_PAGE}${encodeURIComponent(listed.slug)}/` : null });
  if (!known && !kind) lines.push({ text: 'On no list Navlen reads under this name, which proves nothing. Look them up before you send personal details' });
  return lines;
}

/** What is known about these companies: the company as its jobs have it → { hires, known, kind, remote, company }. */
export async function companiesOf(names) {
  const out = new Map();
  const spellings = [...new Set(names.filter(Boolean).map((n) => n.trim().toLowerCase()).filter(Boolean))];
  if (!spellings.length) return out;
  const p = await getDb();
  const { homeCountry } = await loadProfile();
  const found = new Map();
  for (const batch of inBatches(spellings, 1000)) {
    const [rows] = await p.query('SELECT company_key, hires, known, facts FROM company_checks WHERE company_key IN (?)', [batch]);
    for (const r of rows) found.set(r.company_key, r);
  }
  for (const name of names) {
    const r = found.get(name?.trim().toLowerCase());
    if (!r || out.has(name)) continue;
    const facts = typeof r.facts === 'string' ? JSON.parse(r.facts) : r.facts;
    out.set(name, {
      hires: r.hires, known: !!r.known, kind: facts.kind,
      remote: remoteLines(facts, r.hires, homeCountry), company: companyLines(facts, !!r.known),
    });
  }
  return out;
}

/** The condition for the list: 'yes' and 'no' are remote jobs at companies that do or don't hire where you live, 'unknown' the companies nothing is known of. */
export function companyFilterSql(value, isRemoteSql) {
  const has = (condition) => `EXISTS (SELECT 1 FROM company_checks cc WHERE cc.company_key = LOWER(TRIM(j.company)) AND ${condition})`;
  if (value === 'yes' || value === 'no') return `(${isRemoteSql} AND ${has(`cc.hires = '${value}'`)})`;
  return value === 'known' ? has('cc.known = 1') : value === 'unknown' ? has('cc.known = 0') : null;
}
