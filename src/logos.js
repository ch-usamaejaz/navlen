// Companies' logos, for the map. Some sources send the address of one, and a company's own board on
// Greenhouse, Ashby or Lever has one too. A run downloads them into MySQL and the API serves them from
// there, so no other site learns which jobs you look at. For a company without one the dashboard draws
// its first letter.
import { getDb } from './db.js';
import { HttpError, fetchText, request } from './http.js';
import { nameKeys } from './company-names.js';
import { pMap } from './concurrency.js';

const PER_RUN = 80;
const CHECK_AGAIN_DAYS = 90;
const MAX_BYTES = 1_500_000;

/** Where a company's board shows its logo: its page, and what to look for on it. */
const BOARD_PAGES = {
  greenhouse: {
    page: (slug) => `https://boards.greenhouse.io/embed/job_board?for=${slug}`,
    logo: /(https:\/\/[^"'\s)&]+\/external_greenhouse_job_boards\/logos\/[^"'\s)&]+)/,
  },
  ashby: { page: (slug) => `https://jobs.ashbyhq.com/${slug}`, logo: /"logoSquareImageUrl":"(https:[^"]+)"/ },
  lever: { page: (slug) => `https://jobs.lever.co/${slug}`, logo: /<img alt="[^"]* logo" src="(https:[^"]+)"/ },
};

const keysOf = (company) => nameKeys(company).map((k) => k.exact.slice(0, 120));

/** An address on the open web, not one of this computer or the network it is on. */
export function isWebAddress(url) {
  let u;
  try { u = new URL(url); } catch { return false; }
  return u.protocol === 'https:' && /\.[a-z]{2,}$/i.test(u.hostname) && !/\.(local|localhost|internal|lan|home|arpa)$/i.test(u.hostname);
}

/** What kind of picture this is, and its size: { type, width, height }, or null for anything else. */
export function pictureInfo(b) {
  if (b.length < 30) return null;
  const word = (from, to) => b.toString('latin1', from, to);
  if (word(1, 4) === 'PNG') return { type: 'image/png', width: b.readUInt32BE(16), height: b.readUInt32BE(20) };
  if (word(0, 3) === 'GIF') return { type: 'image/gif', width: b.readUInt16LE(6), height: b.readUInt16LE(8) };
  if (word(0, 4) === 'RIFF' && word(8, 12) === 'WEBP') {
    const type = 'image/webp';
    if (word(12, 16) === 'VP8X') return { type, width: b.readUIntLE(24, 3) + 1, height: b.readUIntLE(27, 3) + 1 };
    if (word(12, 16) === 'VP8L') return { type, width: (b.readUInt32LE(21) & 0x3fff) + 1, height: ((b.readUInt32LE(21) >>> 14) & 0x3fff) + 1 };
    return { type, width: b.readUInt16LE(26) & 0x3fff, height: b.readUInt16LE(28) & 0x3fff };
  }
  if (b.readUInt16BE(0) !== 0xffd8) return null;
  for (let i = 2; i + 9 < b.length;) { // a JPEG: its size is in the first frame header
    if (b[i] !== 0xff) { i += 1; continue; }
    const marker = b[i + 1];
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      return { type: 'image/jpeg', width: b.readUInt16BE(i + 7), height: b.readUInt16BE(i + 5) };
    }
    i += marker === 0xff ? 1 : 2 + b.readUInt16BE(i + 2);
  }
  return null;
}

/** Whether a picture works as a small square: not a wide company name, not a speck and not a poster. */
export function isLogo(info) {
  if (!info) return false;
  const { width, height } = info;
  return Math.min(width, height) >= 24 && Math.max(width, height) <= 2400 && width / height >= 0.7 && width / height <= 1.45;
}

/** Remember where the logos are: of the jobs whose feed sent one (`logo`), and of the company boards. */
export async function noteLogos(jobs, boards = []) {
  const found = new Map();
  for (const { company, logo } of jobs) {
    const [key] = logo && isWebAddress(logo) && logo.length <= 1000 ? keysOf(company) : [];
    if (key && !found.has(key)) found.set(key, logo);
  }
  for (const { company, ats, slug } of boards) {
    const [key] = BOARD_PAGES[ats] ? keysOf(company) : [];
    if (key) found.set(key, BOARD_PAGES[ats].page(encodeURIComponent(slug)));
  }
  if (!found.size) return 0;
  const p = await getDb();
  // Another address gets its chance where the one before was no use, or is old.
  await p.query(
    `INSERT INTO company_logos (company_key, url) VALUES ?
     ON DUPLICATE KEY UPDATE
       checked_at = IF(url <> VALUES(url) AND (image IS NULL OR checked_at < NOW() - INTERVAL ${CHECK_AGAIN_DAYS} DAY), NULL, checked_at),
       url = IF(checked_at IS NULL, VALUES(url), url)`,
    [[...found]]
  );
  return found.size;
}

/** The picture at an address, or on the board page it names: { type, image }, or null when it's no use. */
async function download(url) {
  const board = Object.values(BOARD_PAGES).find((b) => url.startsWith(b.page('')));
  const address = board ? board.logo.exec(await fetchText(url, { retries: 1 }))?.[1] : url;
  if (!address) return null;
  const { body } = await request(address, { as: 'bytes', retries: 1, allow: isWebAddress, maxBytes: MAX_BYTES });
  const info = pictureInfo(body);
  return isLogo(info) ? { type: info.type, image: body } : null;
}

/** Download the logos still missing for companies with a fully scored job, the best jobs' first. */
export async function fetchLogos({ limit = PER_RUN } = {}) {
  const p = await getDb();
  const [companies] = await p.query(
    `SELECT j.company FROM jobs j JOIN scored_jobs s ON s.job_id = j.id
     WHERE s.stage = 'full' AND j.filter_status <> 'rejected' AND j.company IS NOT NULL
     GROUP BY j.company ORDER BY MAX(COALESCE(s.pro_score, s.score)) DESC`
  );
  const wanted = [...new Set(companies.flatMap((c) => keysOf(c.company)))];
  if (!wanted.length) return { fetched: 0, unusable: 0 };
  const [rows] = await p.query('SELECT company_key, url FROM company_logos WHERE checked_at IS NULL AND company_key IN (?)', [wanted]);
  const urls = new Map(rows.map((r) => [r.company_key, r.url]));
  const todo = wanted.filter((key) => urls.has(key)).slice(0, limit);
  let fetched = 0;
  let unusable = 0;
  await pMap(todo, async (key) => {
    let logo = null;
    try { logo = await download(urls.get(key)); } catch (e) {
      if (!(e instanceof HttpError && e.status >= 400 && e.status < 500)) return; // the next run tries again
    }
    if (logo) fetched += 1; else unusable += 1;
    await p.execute('UPDATE company_logos SET type = ?, image = ?, checked_at = NOW() WHERE company_key = ?', [logo?.type ?? null, logo?.image ?? null, key]);
  }, 4);
  return { fetched, unusable };
}

/** Where the API serves these companies' logos: name → path, for those that have one. */
export async function logosOf(companies) {
  const keys = new Map([...new Set(companies.filter(Boolean))].map((c) => [c, keysOf(c)]));
  const all = [...new Set([...keys.values()].flat())];
  if (!all.length) return new Map();
  const p = await getDb();
  const [rows] = await p.query('SELECT company_key, UNIX_TIMESTAMP(checked_at) AS at FROM company_logos WHERE image IS NOT NULL AND company_key IN (?)', [all]);
  const paths = new Map(rows.map((r) => [r.company_key, `/api/logos/${encodeURIComponent(r.company_key)}?at=${Number(r.at)}`]));
  return new Map([...keys].map(([name, mine]) => [name, mine.map((k) => paths.get(k)).find(Boolean)]).filter(([, path]) => path));
}

/** One logo: { type, image }, or null. */
export async function loadLogo(key) {
  const p = await getDb();
  const [[row]] = await p.query('SELECT type, image FROM company_logos WHERE company_key = ? AND image IS NOT NULL', [key]);
  return row ?? null;
}
