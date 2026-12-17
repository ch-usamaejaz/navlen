// The same company is "Monzo" in a posting and "MONZO BANK LTD" on an official list. Two names are
// compared by their keys: what is left of a name without its legal form and its country, run together,
// so "Google (UK) Limited" and "Google LLC" are both "google".
import { stripAccents } from './words.js';

const words = (text) => new Set(text.split(/\s+/));

const LEGAL_FORMS = words(`limited ltd plc llp lp llc lc pllc pc inc incorporated corp corporation co company na pbc
  bv nv cv vof gmbh ag kg se sa sas sarl srl spa ab as aps oy dac uc ulc clg cic cio pvt private pty ltee`);
const COUNTRIES = words('uk gb britain usa us america americas canada ireland irl netherlands nederland holland nl europe eu emea');
// What companies add to the name people know: "Monzo Bank", "Notion Labs", "Robinhood Markets".
const ADDED = words(`international global worldwide group holding holdings management enterprises services solutions operations
  bank payments financial markets business media energy research engineering development studio studios digital online hq
  technologies technology tech labs lab software systems computing platforms platform networks com io ai app`);

// "Roofoods Ltd t/a Deliveroo", "STRYDER CORPORATION D B A HANDSHAKE": the name people know comes after.
const ALSO_KNOWN = /\s(?:t\s?\/\s?a|trading\s+as|d\s?\/?\s?b\s?\/?\s?a|a\s?\/?\s?k\s?\/?\s?a|f\s?\/?\s?k\s?\/?\s?a|formerly(?:\s+known\s+as)?)[\s:.]+/i;

function split(name) {
  return stripAccents(name).toLowerCase()
    .replace(/&/g, ' and ').replace(/['’`]/g, '')
    .replace(/\bunited kingdom\b|\bgreat britain\b/g, 'uk').replace(/\bunited states(?: of america)?\b/g, 'usa').replace(/\bnorth america\b/g, 'america')
    .replace(/\bnational association\b/g, 'na')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .replace(/(?<!\p{L})\p{L}(?: \p{L})+(?!\p{L})/gu, (letters) => letters.replaceAll(' ', '')) // "B.V." and "B V" are "bv"
    .trim().split(' ').filter(Boolean);
}

/** Whether a company finds people for others. Its postings don't say who you would work for. */
export const isRecruiter = (name) => /(?<!\p{L})(recruit\p{L}*|staffing|resourcing|headhunt\p{L}*|talent|placements?|uitzend\p{L}*)(?!\p{L})/iu.test(name ?? '');

/** The words without those at the end that are in one of these sets. One always stays, and so does what "of" belongs to. */
function without(tokens, ...sets) {
  let end = tokens.length;
  while (end > 1 && (tokens[end - 1] === 'and' || sets.some((s) => s.has(tokens[end - 1]))) && !/^(of|for|the|in)$/.test(tokens[end - 2])) end -= 1;
  return tokens.slice(0, end);
}

/**
 * What to compare a name by: [{ exact, close }], one for every name in it ("Toasttab UK Limited T/A Toast"
 * has two). With the same `exact` it is the same name. With the same `close`, which also leaves out what
 * companies add to their names, it may be: "Wayve" and "Wayve Technologies Ltd".
 */
export function nameKeys(name) {
  const text = String(name ?? '');
  const inBrackets = /^(.{2,}?)\s*\(([^()]{2,})\)\s*$/.exec(text)?.slice(1) ?? [];
  const keys = new Map();
  for (const one of [...text.split(ALSO_KNOWN), ...inBrackets]) {
    let tokens = split(one);
    if (tokens.length > 1 && tokens[0] === 'the') tokens = tokens.slice(1);
    const exact = without(tokens, LEGAL_FORMS, COUNTRIES).join('');
    if (exact.length < 2 || LEGAL_FORMS.has(exact) || COUNTRIES.has(exact)) continue; // "(UK)"
    const close = without(tokens, LEGAL_FORMS, COUNTRIES, ADDED).join('');
    keys.set(exact, { exact, close: close.length > 1 && !ADDED.has(close) ? close : exact });
  }
  return [...keys.values()];
}
