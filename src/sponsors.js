// Can this employer sponsor a work visa? Keeps the official lists (src/sponsor-lists.js) in MySQL and
// looks up every job's employer on the lists of the countries the job is in. No AI: it compares names
// (src/company-names.js), and always says which name it found, so you can tell whether that's them.
import { getDb } from './db.js';
import { loadProfile } from './candidate.js';
import { countriesIn } from './countries.js';
import { isRecruiter, nameKeys } from './company-names.js';
import { SPONSOR_LISTS } from './sponsor-lists.js';

/** The lists that mean something to you: none if you need no visa, and never your own country's. */
const listsFor = ({ needsVisaAbroad, homeCountry }) => (needsVisaAbroad ? SPONSOR_LISTS.filter((l) => l.country !== homeCountry) : []);

const inBatches = function* inBatches(items, size) {
  for (let i = 0; i < items.length; i += size) yield items.slice(i, i + size);
};

// --- the lists ---------------------------------------------------------------------------------------

const dateText = (date, options) => new Date(`${date}T12:00:00Z`).toLocaleDateString('en-GB', { ...options, month: 'long', year: 'numeric', timeZone: 'UTC' });
/** The time a list covers: "from October 2024 to September 2026", or "as of 10 December 2026". */
function covers(since, asOf) {
  if (!asOf) return '';
  return since ? `from ${dateText(since)} to ${dateText(asOf)}` : `as of ${dateText(asOf, { day: 'numeric' })}`;
}

/** Every list that counts for you, with what is stored of it. */
export async function sponsorLists() {
  const p = await getDb();
  const [rows] = await p.query(
    `SELECT list, employers, error, loaded_at, TIMESTAMPDIFF(HOUR, loaded_at, NOW()) AS age_hours,
            DATE_FORMAT(since, '%Y-%m-%d') AS since, DATE_FORMAT(as_of, '%Y-%m-%d') AS as_of
     FROM sponsor_lists`
  );
  const stored = new Map(rows.map((r) => [r.list, r]));
  return listsFor(await loadProfile()).map(({ key, country, title, page, licence = false, days }) => {
    const r = stored.get(key);
    return {
      key, country, title, page, licence,
      employers: Number(r?.employers ?? 0), covers: covers(r?.since, r?.as_of), loadedAt: r?.loaded_at ?? null, error: r?.error ?? null,
      // Half a day early, so a list that lasts a week is read again by the run a week later.
      due: r?.loaded_at == null || Number(r.age_hours) >= days * 24 - 12,
    };
  });
}

/**
 * Download the lists that are due, or all of them. One that can't be read stays as it was, and the next
 * run tries it again. Returns those: [{ country, error, loadedAt }].
 */
export async function refreshSponsorLists({ all = false, log = () => {} } = {}) {
  const p = await getDb();
  const failed = [];
  for (const { key, country, due, loadedAt } of await sponsorLists()) {
    if (!due && !all) continue;
    try {
      const loaded = await SPONSOR_LISTS.find((l) => l.key === key).load();
      const n = loaded.employers.length;
      if (n < 1000) throw new Error(`it came with ${n ? `only ${n}` : 'no'} employers, so something is wrong with it`);
      log(`${country}: ${(await storeSponsorList(key, loaded)).toLocaleString('en')} employers, as of ${loaded.asOf}`);
    } catch (e) {
      await p.execute('INSERT INTO sponsor_lists (list, error) VALUES (?, ?) ON DUPLICATE KEY UPDATE error = VALUES(error)', [key, String(e.message).slice(0, 500)]);
      failed.push({ country, error: e.message, loadedAt });
      log(`✗ ${country}: ${e.message}`);
    }
  }
  return failed;
}

/** Replace a list: { since, asOf, employers: [{ name, place, permits }] }. Returns how many employers it has. */
export async function storeSponsorList(key, { since = null, asOf = null, employers }) {
  // An employer can be there many times, once per office or spelling: it adds up, under its busiest one's name.
  const byName = new Map();
  for (const { name, place = null, permits = null } of employers) {
    for (const { exact, close } of nameKeys(name)) {
      const e = byName.get(exact);
      if (!e) byName.set(exact, { close, name, place, permits, most: permits });
      else if (permits) {
        e.permits += permits;
        if (permits > e.most) Object.assign(e, { name, place, most: permits });
      }
    }
  }
  const count = new Set([...byName.values()].map((e) => e.name)).size;
  const conn = await (await getDb()).getConnection();
  try {
    await conn.beginTransaction();
    await conn.query('DELETE FROM sponsor_employers WHERE list = ?', [key]);
    for (const batch of inBatches([...byName], 2000)) {
      await conn.query('INSERT IGNORE INTO sponsor_employers (list, name_key, close_key, name, place, permits) VALUES ?', [
        batch.map(([exact, e]) => [key, exact.slice(0, 120), e.close.slice(0, 120), e.name.slice(0, 255), e.place?.slice(0, 120) || null, e.permits]),
      ]);
    }
    await conn.query(
      `INSERT INTO sponsor_lists (list, since, as_of, employers, loaded_at, error) VALUES (?, ?, ?, ?, NOW(), NULL)
       ON DUPLICATE KEY UPDATE since = VALUES(since), as_of = VALUES(as_of), employers = VALUES(employers), loaded_at = NOW(), error = NULL`,
      [key, since, asOf, count]
    );
    await conn.commit();
  } catch (e) {
    await conn.rollback();
    throw e;
  } finally {
    conn.release();
  }
  return count;
}

// --- every job's employer ------------------------------------------------------------------------------

/** The employers on a list with one of these keys: key → the one with the most permits, or the shortest name. */
async function lookUp(p, list, column, keys) {
  const found = new Map();
  for (const batch of inBatches([...new Set(keys)], 1000)) {
    const [rows] = await p.query(
      `SELECT ${column} AS k, name, place, permits FROM sponsor_employers WHERE list = ? AND ${column} IN (?)
       ORDER BY permits DESC, CHAR_LENGTH(name)`,
      [list, batch]
    );
    for (const r of rows) if (!found.has(r.k)) found.set(r.k, r);
  }
  return found;
}

/**
 * Look up the employer of every job on the lists of the countries the job is in, and store the answers
 * (job_sponsors). Not the ones you marked as no sponsor: you know better than a list. Returns { jobs, found }: how many jobs were looked up, and for how many the employer is on a list.
 */
export async function matchSponsors() {
  const p = await getDb();
  const lists = new Map((await sponsorLists()).filter((l) => l.loadedAt).map((l) => [l.country, l.key]));
  const [jobs] = await p.query(
    `SELECT j.id, j.company, j.location FROM jobs j
     WHERE j.filter_status <> 'rejected' AND TRIM(COALESCE(j.company, '')) <> ''
       AND NOT EXISTS (SELECT 1 FROM company_flags cf WHERE cf.visa_sponsor = 0 AND cf.company_key = LOWER(TRIM(j.company)))`
  );
  const asked = new Map([...lists.values()].map((list) => [list, []]));
  for (const { id, company, location } of jobs) {
    // That a recruiter is on a list says nothing about the employer behind its posting.
    const keys = isRecruiter(company) ? [] : nameKeys(company);
    for (const country of keys.length ? countriesIn(location) : []) asked.get(lists.get(country))?.push({ id, keys });
  }

  const rows = [];
  for (const [list, here] of asked) {
    const same = await lookUp(p, list, 'name_key', here.flatMap((j) => j.keys.map((k) => k.exact)));
    const close = await lookUp(p, list, 'close_key', here.flatMap((j) => j.keys.map((k) => k.close)));
    for (const { id, keys } of here) {
      const bySame = keys.map((k) => same.get(k.exact)).find(Boolean);
      const hit = bySame ?? keys.map((k) => close.get(k.close)).find(Boolean);
      rows.push([id, list, bySame ? 'same' : hit ? 'close' : 'none', hit?.name ?? null, hit?.place ?? null, hit?.permits ?? null]);
    }
  }

  const conn = await p.getConnection();
  try {
    await conn.beginTransaction();
    await conn.query('DELETE FROM job_sponsors');
    for (const batch of inBatches(rows, 2000)) await conn.query('INSERT INTO job_sponsors (job_id, list, found, name, place, permits) VALUES ?', [batch]);
    await conn.commit();
  } catch (e) {
    await conn.rollback();
    throw e;
  } finally {
    conn.release();
  }
  return { jobs: new Set(rows.map((r) => r[0])).size, found: new Set(rows.filter((r) => r[2] !== 'none').map((r) => r[0])).size };
}

// --- in words ------------------------------------------------------------------------------------------

/** One answer in a few words and as a whole sentence, without its full stop: { short, text }. */
export function inWords({ list: key, found, name, place, permits, since, asOf }) {
  const { licence, on, off } = SPONSOR_LISTS.find((l) => l.key === key);
  const span = since ? `between ${dateText(since)} and ${dateText(asOf)}` : '';
  if (found === 'none') return { short: licence ? 'Not a listed visa sponsor' : '', text: off(span) };
  const short = found === 'same'
    ? (licence ? 'Can sponsor a visa' : 'Has sponsored visas')
    : (licence ? 'May be able to sponsor a visa' : 'May have sponsored visas');
  return { short, text: `${short}: ${on(place ? `${name} (${place})` : name, permits, span)}` };
}

const ORDER = ['same', 'close', 'none'];

/**
 * What the lists say about the employers of these jobs: job id → [{ found, licence, short, text, page }],
 * the best answer first. Not being on a list is only said when no list has them.
 */
export async function sponsorsOf(jobIds) {
  const out = new Map();
  const lists = new Map(listsFor(await loadProfile()).map((l) => [l.key, l]));
  if (!jobIds.length || !lists.size) return out;
  const p = await getDb();
  const [rows] = await p.query(
    `SELECT js.job_id, js.list, js.found, js.name, js.place, js.permits,
            DATE_FORMAT(l.since, '%Y-%m-%d') AS since, DATE_FORMAT(l.as_of, '%Y-%m-%d') AS asOf
     FROM job_sponsors js JOIN sponsor_lists l ON l.list = js.list WHERE js.job_id IN (?) AND js.list IN (?)`,
    [jobIds, [...lists.keys()]]
  );
  const answer = (r) => {
    const { licence = false, page } = lists.get(r.list);
    return { found: r.found, licence, ...inWords(r), page };
  };
  for (const [id, mine] of Map.groupBy(rows, (r) => Number(r.job_id))) {
    const all = mine.map(answer).sort((a, b) => ORDER.indexOf(a.found) - ORDER.indexOf(b.found) || b.licence - a.licence);
    const some = all.filter((a) => a.found !== 'none');
    out.set(id, some.length ? some : all);
  }
  return out;
}

/** The answers that matter for a job: none when it needs no visa, or when its posting rules sponsorship out. */
export function answersFor(answers = [], { visaOutlook, visaSignal } = {}) {
  const settled = visaOutlook === 'not_needed' || visaOutlook === 'excluded' || (!visaOutlook && visaSignal === 'no_sponsorship');
  return settled ? [] : answers;
}

/**
 * What the full score is told about the employer and visas. `marked`: you said yourself that they sponsor.
 * The prompts in src/prompts.js refer to this as the known visa sponsor list.
 */
export function sponsorNote(answers = [], marked = false) {
  const said = (found) => answers.filter((a) => a.found === found).map((a) => a.text).join('. ');
  if (marked) return 'YES (on the curated list; treat as visa-friendly)';
  if (said('same')) return `YES (${said('same')}. Official list; treat as visa-friendly)`;
  if (said('close')) return `MAYBE (${said('close')}. Official list: if that is this company, treat as visa-friendly)`;
  if (said('none')) return `NO (${said('none')}. Official list; weigh that with what you know about the company)`;
  return 'NO (not on the curated list; rely on what you know about the company)';
}
