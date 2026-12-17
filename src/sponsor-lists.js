// The official lists of who can sponsor a work visa. The UK and the Netherlands license employers and
// publish who has a licence. Ireland, Canada and the US publish which employers they gave permits to:
// being on there shows an employer has done it before, and missing from it proves nothing.
//
// All of them are public. Navlen downloads a list whole and looks employers up on this computer, so
// nobody learns which ones you look at.
import { decodeEntities, fetchJson, fetchText, request } from './http.js';
import { readCsv, readXlsx } from './spreadsheets.js';

const BIG = { timeoutMs: 180_000 };
const excel = async (url) => readXlsx((await request(url, { as: 'bytes', ...BIG })).body);

const day = (year, month, date) => new Date(Date.UTC(year, month - 1, date)).toISOString().slice(0, 10);
/** The last day of a month; months run on past 12. */
const monthEnd = (year, month) => day(year, month + 1, 0);
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const monthIn = (text) => MONTHS.findIndex((m) => new RegExp(`\\b${m}`, 'i').test(text)) + 1;
const number = (text) => Number(String(text ?? '').replace(/,/g, '')) || 0;

/** Reads a table by the names of its columns, so a new column doesn't move the others. */
function columns(header, wanted) {
  const at = {};
  for (const [key, name] of Object.entries(wanted)) {
    at[key] = header.findIndex((h) => name.test(h));
    if (at[key] < 0) throw new Error(`the list has no column like "${name.source}" any more`);
  }
  return at;
}

// --- United Kingdom: the register of licensed sponsors -----------------------------------------------

/** Employers that may sponsor a Skilled Worker. With a B rating they can't take anyone new on. */
export function ukEmployers(csv) {
  const rows = readCsv(csv);
  const at = columns(rows.next().value, { name: /^organisation name/i, town: /^town/i, rating: /rating/i, route: /^route/i });
  const out = [];
  for (const row of rows) {
    if (row[at.route] === 'Skilled Worker' && /A rating/.test(row[at.rating])) out.push({ name: row[at.name].trim(), place: row[at.town].trim() });
  }
  return out;
}

async function loadUk() {
  const doc = await fetchJson('https://www.gov.uk/api/content/government/publications/register-of-licensed-sponsors-workers');
  const file = doc.details.attachments.find((a) => /\.csv$/i.test(a.url));
  return { asOf: doc.public_updated_at.slice(0, 10), employers: ukEmployers(await fetchText(file.url, BIG)) };
}

// --- Netherlands: the register of recognised sponsors --------------------------------------------------

export function dutchEmployers(html) {
  return [...html.matchAll(/<th scope="row">([\s\S]*?)<\/th>/g)].map((m) => ({ name: decodeEntities(m[1]).trim() }));
}

async function loadNl() {
  const html = await fetchText('https://ind.nl/en/public-register-recognised-sponsors/public-register-work', BIG);
  const [, date, month, year] = /last updated on (\d+) (\w+) (\d{4})/i.exec(html) ?? [];
  return { asOf: year ? day(Number(year), monthIn(month), Number(date)) : null, employers: dutchEmployers(html) };
}

// --- Ireland: employment permits by employer -------------------------------------------------------------

/** One year's file: { employers, months }, months being how far into the year it goes. Its headings change every year. */
export function irishEmployers(rows) {
  const top = rows.findIndex((r) => r.some((c) => /total/i.test(c)) && r.filter((c) => monthIn(c)).length > 0);
  if (top < 0) throw new Error('the list has no row with its months any more');
  const total = rows[top].findIndex((c) => /total/i.test(c));
  let months = 0;
  const employers = [];
  for (const row of rows.slice(top + 1)) {
    if (!/^(grand )?total$/i.test(row[0])) employers.push({ name: row[0], permits: number(row[total]) });
    else rows[top].forEach((c, i) => { if (number(row[i])) months = Math.max(months, monthIn(c)); });
  }
  return { employers, months };
}

const IE_PAGE = 'https://enterprise.gov.ie/en/what-we-do/workplace-and-skills/employment-permits/statistics/';

/** This year's file and last year's. Each year has a page of its own, with its file on it. */
async function loadIe() {
  const pages = [...(await fetchText(IE_PAGE)).matchAll(/href="([^"]*employment-permit-statistics-(\d{4})\.html)"/gi)]
    .map(([, href, year]) => ({ url: new URL(href, IE_PAGE).href, year: Number(year) })).sort((a, b) => b.year - a.year).slice(0, 2);
  if (pages.length < 2) throw new Error("the page doesn't link the years' pages any more");
  const years = [];
  for (const { url, year } of pages) {
    const file = /href="([^"]*companies[^"]*\.xlsx)"/i.exec(await fetchText(url))?.[1];
    if (!file) throw new Error(`the page for ${year} has no file of employers`);
    years.push({ year, ...irishEmployers(await excel(new URL(file, url).href)) });
  }
  const [last, first] = years;
  return { since: day(first.year, 1, 1), asOf: monthEnd(last.year, last.months), employers: years.flatMap((y) => y.employers) };
}

// --- Canada: employers approved to hire from abroad ---------------------------------------------------------

/** One quarter's file. Farm work and low-wage jobs have programs of their own, which say nothing about yours. */
export function canadianEmployers(rows) {
  const top = rows.findIndex((r) => r.some((c) => /^employer/i.test(c)) && r.some((c) => /positions/i.test(c)));
  if (top < 0) throw new Error('the list has no row with its headings any more');
  const at = columns(rows[top], { name: /^employer/i, program: /stream/i, permits: /positions/i });
  return rows.slice(top + 1).filter((r) => r[at.name] && /^(high wage|global talent)/i.test(r[at.program]))
    .map((r) => ({ name: r[at.name], permits: number(r[at.permits]) }));
}

async function loadCa() {
  const { result } = await fetchJson('https://open.canada.ca/data/api/3/action/package_show?id=90fed587-1364-4f33-a9ee-208181dc0b97');
  const files = result.resources.map(({ url }) => ({ url, quarter: /(\d{4})q(\d)_pos_en\.xlsx$/i.exec(url) }))
    .filter((f) => f.quarter).map(({ url, quarter: [, year, q] }) => ({ url, year: Number(year), q: Number(q) }))
    .sort((a, b) => b.year - a.year || b.q - a.q).slice(0, 4);
  if (!files.length) throw new Error('the page has no quarterly files any more');
  const employers = [];
  for (const f of files) employers.push(...canadianEmployers(await excel(f.url)));
  const [last, first] = [files[0], files.at(-1)];
  return { since: day(first.year, first.q * 3 - 2, 1), asOf: monthEnd(last.year, last.q * 3), employers };
}

// --- United States: H-1B approvals by employer ------------------------------------------------------------

/** One year of approvals for people new to the employer: its first visa for them, or one taken over from another. */
export function americanEmployers(csv) {
  const rows = readCsv(csv);
  const at = columns(rows.next().value, { name: /^employer/i, measure: /^measure names/i, permits: /^measure values/i });
  const out = [];
  for (const row of rows) {
    const permits = number(row[at.permits]);
    if (permits > 0 && row[at.name].trim() && /^(new employment|change of employer) approval$/i.test(row[at.measure])) {
      out.push({ name: row[at.name].trim(), permits });
    }
  }
  return out;
}

const US_PAGE = 'https://www.uscis.gov/tools/reports-and-studies/h-1b-employer-data-hub';

async function loadUs() {
  const page = (await fetchText(US_PAGE)).replace(/&nbsp;/g, ' ');
  const [fiscalYear, quarter] = (/through fiscal year (\d{4}) \(quarter (\d)\)/i.exec(page) ?? []).slice(1).map(Number);
  if (!fiscalYear) throw new Error("the page doesn't say which years it covers any more");
  const employers = [];
  for (const year of [fiscalYear, fiscalYear - 1]) {
    // The column's name does end in three spaces.
    const query = `Measure%20Names=New%20Employment%20Approval,Change%20of%20Employer%20Approval&Fiscal%20Year%20%20%20=${year}`;
    employers.push(...americanEmployers(await fetchText(`https://bigdataanalyticspub-sb.uscis.dhs.gov/views/H1BEmployerDataHub-Final/H1BPublic.csv?${query}`, BIG)));
  }
  // A fiscal year starts in October of the year before.
  return { since: day(fiscalYear - 2, 10, 1), asOf: monthEnd(fiscalYear - 1, 9 + quarter * 3), employers };
}

// ---------------------------------------------------------------------------------------------------

/**
 * licence: being on the list is what lets an employer sponsor. The others count the permits given.
 * days: how long a download lasts. `on` and `off` say in a sentence what the list has about an employer.
 */
export const SPONSOR_LISTS = [
  {
    key: 'uk', country: 'United Kingdom', title: 'Licensed sponsors', licence: true, days: 7, load: loadUk,
    page: 'https://www.gov.uk/government/publications/register-of-licensed-sponsors-workers',
    on: (name) => `${name} is on the UK's list of licensed sponsors`,
    off: () => "Not on the UK's list of licensed sponsors under this name",
  },
  {
    key: 'nl', country: 'Netherlands', title: 'Recognised sponsors', licence: true, days: 7, load: loadNl,
    page: 'https://ind.nl/en/public-register-recognised-sponsors/public-register-work',
    on: (name) => `${name} is on the Dutch list of recognised sponsors`,
    off: () => 'Not on the Dutch list of recognised sponsors under this name',
  },
  {
    key: 'ie', country: 'Ireland', title: 'Employers given work permits', days: 7, load: loadIe, page: IE_PAGE,
    on: (name, n, span) => `${name} got ${n} Irish work ${n === 1 ? 'permit' : 'permits'} ${span}`,
    off: (span) => `No Irish work permits under this name ${span}`,
  },
  {
    key: 'ca', country: 'Canada', title: 'Employers approved to hire from abroad', days: 30, load: loadCa,
    page: 'https://open.canada.ca/data/en/dataset/90fed587-1364-4f33-a9ee-208181dc0b97',
    on: (name, n, span) => `${name} was approved to hire ${n} ${n === 1 ? 'person' : 'people'} from abroad in Canada ${span}`,
    off: (span) => `No approvals to hire from abroad in Canada under this name ${span}`,
  },
  {
    key: 'us', country: 'United States', title: 'Employers approved for H-1B hires', days: 30, load: loadUs, page: US_PAGE,
    on: (name, n, span) => `${name} was approved for ${n} new H-1B ${n === 1 ? 'hire' : 'hires'} ${span}`,
    off: (span) => `No new H-1B hires approved under this name ${span}`,
  },
];
