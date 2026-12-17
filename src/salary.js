// What a job pays a year. Some sources send it as numbers (job.pay); the others write it in the posting, often in
// its last lines: "Annual Salary: $370,000 — $450,000 USD", "CHF 100'000 - 120'000", "35 000 - 45 000 PLN gross monthly".
import { PLACES, shortName } from './countries.js';
import { stripAccents } from './words.js';

const RATES_TO_USD = {
  USD: 1, EUR: 1.08, GBP: 1.28, CAD: 0.73, AUD: 0.65, NZD: 0.60, CHF: 1.12, SGD: 0.74, INR: 0.012, PKR: 0.0036, JPY: 0.0066,
  PLN: 0.25, SEK: 0.095, NOK: 0.093, DKK: 0.145, CZK: 0.043, HUF: 0.0027, RON: 0.22, BRL: 0.18, MXN: 0.055, ZAR: 0.055,
  AED: 0.272, SAR: 0.266, ILS: 0.27, HKD: 0.128, ISK: 0.0072, MYR: 0.22, THB: 0.029, PHP: 0.017, IDR: 0.00006, TRY: 0.025,
};

// --- currencies ----------------------------------------------------------------------------------------

const CODES = Object.keys(RATES_TO_USD).join('|');
const SYMBOLS = {
  '€': 'EUR', '£': 'GBP', '₹': 'INR', '¥': 'JPY', 'zł': 'PLN', 'R$': 'BRL', 'CA$': 'CAD', 'CAD$': 'CAD', 'C$': 'CAD', 'A$': 'AUD', 'AU$': 'AUD', 'AUD$': 'AUD',
  'NZ$': 'NZD', 'S$': 'SGD', 'SG$': 'SGD', 'HK$': 'HKD', 'MX$': 'MXN', 'US$': 'USD', 'USD$': 'USD', euro: 'EUR', euros: 'EUR',
};
/** A bare "$" is the dollar of the country the job is in. */
const DOLLARS = { Canada: 'CAD', Australia: 'AUD', 'New Zealand': 'NZD', Singapore: 'SGD' };
const OWN = { 'United States': 'USD', 'United Kingdom': 'GBP', Poland: 'PLN', Switzerland: 'CHF', ...DOLLARS };

const wordIn = (text, word) => new RegExp(`(?<![\\p{L}])${stripAccents(word).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}])`, 'iu').test(text);
const namedIn = (location, countries) => {
  const text = stripAccents(location ?? '');
  return Object.keys(countries).filter((c) => PLACES[c].some((w) => (w.startsWith(',') ? text.includes(w) : wordIn(text, w))) || new RegExp(`\\b${shortName(c)}\\b`).test(text));
};
const dollarOf = (location) => {
  const here = namedIn(location, { 'United States': 1, ...DOLLARS });
  return here.length === 1 ? DOLLARS[here[0]] ?? 'USD' : 'USD';
};
const currencyOf = (mark, location) => {
  const said = String(mark ?? '').trim();
  if (said === '$') return dollarOf(location);
  return SYMBOLS[said] ?? SYMBOLS[said.toLowerCase()] ?? (said.toUpperCase() in RATES_TO_USD ? said.toUpperCase() : null);
};

// --- reading an amount ---------------------------------------------------------------------------------

const MARK = String.raw`(?:(?:USD|CAD|AUD)\s?\$|(?:US|CA|C|AU|A|NZ|SG|S|HK|MX|R)\$|\$|€|£|₹|¥|zł|\b(?:${CODES})\b|\beuros?\b)`;
// 120000, 120,000, 120.000, 120 000, 100'000, 218,500.00, 39.21, 120k
const NUMBER = String.raw`(?:\d{1,3}(?:[,.'’  ]\d{3})+(?:[.,]\d{1,2})?|\d+(?:[.,]\d{1,2})?)(?![\d])\s?(?:[kK]\b)?`;
const TO = String.raw`\s*(?:gross|brutto)?\s*(?:/\s*(?:yr|year|hr|hour))?\s*(?:-|–|—|\bto\b|\band\b|\bbis\b|\bà\b|\bup to\b)\s*`;
const RANGE = new RegExp(String.raw`(?<![\w.,])(${MARK})?\s?(${NUMBER})\s?(${MARK})?${TO}(${MARK})?\s?(${NUMBER})\s?(${MARK})?(?!\s?(?:m|mm|bn|b|million|billion|trillion|%|\+?\s*(?:years?|yrs?|days|hours|people))\b)`, 'giu');
const SINGLE = new RegExp(String.raw`(?<![\w.,])(?:(${MARK})\s?(${NUMBER})|(${NUMBER})\s?(${MARK}))(?!\s?(?:m|mm|bn|b|million|billion|trillion|%)\b)`, 'giu');
const LPA = /(\d+(?:\.\d+)?)\s*-\s*(\d+(?:\.\d+)?)\s*LPA/i;

function toNumber(said) {
  const isK = /k\s*$/i.test(said);
  const digits = said.replace(/[kK\s]+$/, '').replace(/[,.'’  ](?=\d{3}(?:\D|$))/g, '').replace(',', '.');
  const n = parseFloat(digits);
  return Number.isFinite(n) ? n * (isK ? 1000 : 1) : 0;
}

const PERIODS = [
  ['hourly', 2080, /\b(?:per|an|each|\/)\s?hours?\b|\/\s?hr?\b|\bp\/?h\b|\bhourly\b|\bhour(?:ly)? rate\b|\b(?:pro|die) stunde\b|\/\s?hour/i],
  ['daily', 230, /\b(?:per|a|each)\s?day\b|\/\s?day\b|\bp\/?d\b|\bdaily\b|\bday rate\b|\bpro tag\b/i],
  ['monthly', 12, /\b(?:per|a|each)\s?month\b|\/\s?mo(?:nth)?\b|\bmonthly\b|\bpro monat\b|\bmonatlich\b|\bmensua(?:l|is|les)\b|\bpor mês\b|\bal mes\b|\bal mese\b|\bmiesięcznie\b/i],
  ['annual', 1, /\b(?:per|a|each)\s?(?:year|annum)\b|\/\s?(?:yr|year)\b|\bp\.?\s?a\.?(?=\W|$)|\bannual(?:ly|ized|ised)?\b|\byearly\b|\bpro jahr\b|\bjährlich\b|\bbrutto\/jahr\b|\bral\b|\banual(?:es)?\b/i],
];
const IS_PAY = /\b(?:salar(?:y|ies)|compensation|comp|pay(?:s|ing)?|paid|wages?|base|OTE|on-target|earn(?:s|ings?)?|remuneration|rates?|annum|annual|per year|yearly|gehalt|vergütung|brutto|gross|ral|salário|salario|sueldo|wynagrodzenie|range|offer(?:ing|ed)?)\b|\/\s?(?:yr|year|hr|hour)\b|\bp\.?a\.?(?=\W|$)/i;
/** Money that isn't the pay: what they raised, what they give you for a desk, what their customers spend. */
const ISNT_PAY = /\b(?:raised|funding|valu(?:ed|ation|ing)|series [a-f]|revenue|\bARR\b|turnover|stipend|allowance|budget|reimburs\w*|donat\w*|referral|voucher|gift|sign-?(?:on|ing) bonus|equity grant|home[- ]office|equipment|customers|transactions?|saved|savings|investment|invested|portfolio|assets|processed|steuerfrei|insurance|coverage|credit hour|tuition|learning|education|wellness|lifestyle|match(?:ing)?|fine|grant)\b/i;

const SANE = { min: 5_000, max: 1_500_000 };

/** Per what an amount is: what stands after it, then what stands before it, and else its size. */
function periodOf(after, before, usd) {
  const near = (text) => PERIODS.map(([name, times, re]) => ({ name, times, at: text.search(re) })).filter((p) => p.at >= 0);
  const next = near(after).sort((a, b) => a.at - b.at)[0];
  const said = next ?? near(before).at(-1) ?? null;
  // "Monthly bonus" further on doesn't make $95,000 a month's pay.
  if (said && usd * said.times <= SANE.max * 0.7 && usd * said.times >= SANE.min / 2) return said;
  if (usd >= 15_000) return { name: 'annual', times: 1 };
  return null;
}

/** What a text says a job pays, or null: { minUsd, maxUsd, currency, period }. `location` settles whose dollar it is. */
export function parseSalary(text, { location } = {}) {
  const lines = String(text ?? '').split(/\n+/).map((l) => l.replace(/[ \t]+/g, ' ').trim()).filter(Boolean);
  const found = [];
  lines.forEach((line, i) => {
    if (!/\d/.test(line)) return;
    const lpa = LPA.exec(line);
    if (lpa) found.push(inUsd(+lpa[1] * 100_000, +lpa[2] * 100_000, 'INR', 'annual', 1));
    const heading = lines.slice(Math.max(0, i - 2), i).map((l) => l.slice(-160)).join(' ');
    const read = (match, marks, low, high) => {
      const currency = marks.map((m) => currencyOf(m, location)).find(Boolean);
      // "$142,000 - $200,000 CAD": the code says which dollar.
      const code = marks.map((m) => (m && m.trim() !== '$' ? currencyOf(m, location) : null)).find(Boolean);
      if (!currency) return;
      const before = line.slice(Math.max(0, match.index - 110), match.index);
      const after = line.slice(match.index + match[0].length, match.index + match[0].length + 60);
      const tight = `${before.slice(-45)} ${after.slice(0, 22)}`;
      if (ISNT_PAY.test(tight) && !/\b(?:salary|base pay|pay range|compensation)\b/i.test(tight)) return;
      if (!IS_PAY.test(`${before} ${after}`) && !IS_PAY.test(heading)) return;
      let [min, max] = [toNumber(low), toNumber(high ?? low)];
      if (/k\s*$/i.test(high ?? '') && min < 1000) min = /k\s*$/i.test(low) ? min : min * 1000; // "80 - 120k"
      if (!(min > 0) || max < min || max > min * 12) return;
      const usd = toUsd(min, code ?? currency);
      const period = periodOf(after, `${heading.slice(-60)} ${before}`, usd);
      // One small amount a year is a benefit, not the pay.
      if (!period || (!high && period.name === 'annual' && usd < 20_000)) return;
      found.push(inUsd(min, max, code ?? currency, period.name, period.times));
    };
    for (const m of line.matchAll(RANGE)) read(m, [m[6], m[4], m[3], m[1]], m[2], m[5]);
    if (!found.some(isSane)) for (const m of line.matchAll(SINGLE)) read(m, [m[1], m[4]], m[2] ?? m[3]);
  });
  const sane = found.filter(isSane);
  if (!sane.length) return null;
  // A posting for two countries gives two: the one of the job's own country.
  const own = namedIn(location, OWN).map((c) => OWN[c]);
  return sane.find((s) => own.length === 1 && s.currency === own[0]) ?? sane[0];
}

const isSane = (s) => s.minUsd >= SANE.min && s.maxUsd <= SANE.max;
const inUsd = (min, max, currency, period, times) => ({ minUsd: toUsd(min * times, currency), maxUsd: toUsd(max * times, currency), currency, period });
const TIMES = { hourly: 2080, daily: 230, weekly: 46, monthly: 12, annual: 1 };

/** What a source calls the period of its pay ("1 YEAR", "per-hour-wage", "annual") as one of TIMES. */
export const periodNamed = (text) => (/hour/i.test(text) ? 'hourly' : /day|dai/i.test(text) ? 'daily' : /week/i.test(text) ? 'weekly' : /month/i.test(text) ? 'monthly' : 'annual');

export const toUsd = (amount, currency) => Math.round(amount * (RATES_TO_USD[currency] ?? 1));

/** What a job pays a year, in the currency of its posting: { min, max, currency }, or null. */
export function payOf({ salary_min_usd: min, salary_max_usd: max, salary_currency: currency }) {
  if (min == null) return null;
  const back = (usd) => Math.round(usd / (RATES_TO_USD[currency] ?? 1) / 500) * 500;
  return { min: back(min), max: back(max ?? min), currency: currency in RATES_TO_USD ? currency : 'USD' };
}

/** What a job pays a year, as the dashboard writes it too: "€75k to €90k", "¥11.5m" (web/src/format.js). */
export function payText(pay) {
  if (!pay) return '';
  const say = (n) => new Intl.NumberFormat('en', { style: 'currency', currency: pay.currency, notation: 'compact', maximumFractionDigits: 1, trailingZeroDisplay: 'stripIfInteger' })
    .format(n).replace(/[KM]$/, (unit) => unit.toLowerCase());
  return pay.max > pay.min ? `${say(pay.min)} to ${say(pay.max)}` : say(pay.min);
}

/**
 * What a job pays: the numbers its source sent (job.pay: { min, max, currency, period }, period one of TIMES), else
 * what its salary field, its title or its text say.
 */
export function extractSalary(job) {
  const { pay } = job;
  if (pay?.min > 0 && pay.currency in RATES_TO_USD && TIMES[pay.period ?? 'annual']) {
    const period = pay.period ?? 'annual';
    const read = inUsd(pay.min, Math.max(pay.min, pay.max ?? 0), pay.currency, period, TIMES[period]);
    if (isSane(read)) return read;
  }
  const { location } = job;
  for (const text of [job.salary && `Salary: ${job.salary}`, job.title, job.description]) {
    const read = text ? parseSalary(text, { location }) : null;
    if (read) return read;
  }
  return null;
}
