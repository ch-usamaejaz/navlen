// Where a remote job may be done from. "Remote - United States" and "Europe Only" don't hire everywhere, and
// postings write it in hundreds of ways. This only says that a job is out of reach when it understands every
// word of the location and none of the places can include your country. What it doesn't understand stays open:
// the scoring still reads the posting.
import { countryName, PLACES, REGIONS } from './countries.js';
import { escapeRe, stripAccents } from './words.js';

const codes = (text) => text.split(' ');
const EUROPE = codes('AD AL AT AX BA BE BG BY CH CY CZ DE DK EE ES FI FO FR GB GG GI GR HR HU IE IM IS IT JE LI LT LU LV MC MD ME MK MT NL NO PL PT RO RS RU SE SI SK SM TR UA VA XK');
const MIDDLE_EAST = codes('AE BH EG IL IQ IR JO KW LB OM PS QA SA SY TR YE');
const AFRICA = codes('AO BF BI BJ BW CD CF CG CI CM CV DJ DZ EG ER ET GA GH GM GN GQ GW KE KM LR LS LY MA MG ML MR MU MW MZ NA NE NG RE RW SC SD SL SN SO SS ST SZ TD TG TN TZ UG ZA ZM ZW');
const ASIA = [...codes('AF AM AZ BD BN BT CN GE HK ID IN JP KG KH KP KR KZ LA LK MM MN MO MV MY NP PH PK SG TH TJ TL TM TW UZ VN'), ...MIDDLE_EAST];
const OCEANIA = codes('AU FJ FM KI MH NC NR NZ PF PG PW SB TO TV VU WS');
const AMERICA = codes('AG AR AW BB BM BO BR BS BZ CA CL CO CR CU CW DM DO EC GD GF GP GT GY HN HT JM KN KY LC MQ MX NI PA PE PR PY SR SV TT US UY VC VE');
/** Often meant when somebody says "Middle East" or "EMEA", so a job there isn't out of reach. */
const NEXT_TO_IT = codes('AF KG KZ PK TJ TM UZ');

// What a region's name may take in. In doubt it takes in more: then nothing is dropped.
const GROUPS = [
  [['Europe', 'European Union', 'EU', 'EEA', 'CEE', 'Central Europe', 'Eastern Europe', 'Western Europe', 'Northern Europe', 'Southern Europe', 'DACH', 'Nordics', 'Nordic countries', 'Scandinavia', 'Benelux'], EUROPE],
  [['EMEA'], [...EUROPE, ...MIDDLE_EAST, ...AFRICA, ...NEXT_TO_IT]],
  [['Middle East', 'MENA', 'MEA', 'GCC'], [...MIDDLE_EAST, ...AFRICA, ...NEXT_TO_IT]],
  [['Africa', 'Sub-Saharan Africa', 'West Africa', 'East Africa', 'Southern Africa', 'North Africa'], AFRICA],
  [['Asia', 'South Asia', 'Southeast Asia', 'South East Asia', 'East Asia'], ASIA],
  [['APAC', 'Asia Pacific', 'Asia-Pacific', 'JAPAC', 'APJ'], [...ASIA, ...OCEANIA]],
  [['Oceania', 'ANZ'], OCEANIA],
  [['Americas', 'America', 'AMER', 'North America', 'NAMER', 'Latin America', 'LATAM', 'South America', 'Central America', 'Caribbean'], AMERICA],
];
const ALSO = {
  US: ['USA', 'U.S.', 'U.S.A.', 'United States of America'], GB: ['UK', 'U.K.', 'GBR', 'Great Britain', 'Britain'], AE: ['UAE'], SA: ['KSA'], CA: ['CAN'],
  DE: ['Deutschland'], NL: ['The Netherlands', 'Nederland', 'Holland'], ES: ['España'], IT: ['Italia'], CH: ['Schweiz', 'Suisse'], AT: ['Österreich'], BE: ['België', 'Belgique'],
  PL: ['Polska'], BR: ['Brasil'], MX: ['México'], CZ: ['Czech Republic'], TR: ['Turkey'], KR: ['Korea', 'Republic of Korea'], HK: ['Hong Kong'], MO: ['Macau'], CI: ['Ivory Coast'],
  MM: ['Myanmar', 'Burma'], CG: ['Congo'], CD: ['DRC'], PS: ['Palestine'], BA: ['Bosnia'], MK: ['Macedonia'], GE: ['Georgia'],
};
const CODE_OF = { 'United States': 'US', 'United Kingdom': 'GB', Canada: 'CA', Ireland: 'IE', Netherlands: 'NL' };

// word → { in: the countries it can mean, isCity, isCode }. A code only counts in capitals: "in" isn't India.
const words = new Map();
function add(list, countries, kind = {}) {
  for (const word of list) {
    const key = stripAccents(word).toLowerCase();
    const before = words.get(key);
    if (before && kind.isCity && !before.isCity) continue; // "Mexico" is the country, and "Singapore" too
    words.set(key, { in: new Set([...(before?.in ?? []), ...countries]), isCity: !!kind.isCity, isCode: !!kind.isCode && (before?.isCode ?? true) });
  }
}
const named = new Intl.DisplayNames('en', { type: 'region' });
const ISO = new Set([...EUROPE, ...MIDDLE_EAST, ...AFRICA, ...ASIA, ...OCEANIA, ...AMERICA]);
for (const code of ISO) {
  add([named.of(code), ...(ALSO[code] ?? []).filter((w) => /[a-z]|\./.test(w))], [code]);
  add([code, ...(ALSO[code] ?? []).filter((w) => !/[a-z]|\./.test(w))], [code], { isCode: true });
}
for (const [names, countries] of GROUPS) for (const name of names) add([name], countries, { isCode: name === name.toUpperCase() });
for (const [country, { names, regionCodes = [], cities = [] }] of Object.entries(REGIONS)) {
  add(names, [CODE_OF[country]]);
  add(regionCodes, [CODE_OF[country]], { isCode: true });
  add(cities, [CODE_OF[country]], { isCity: true });
}
add(['AR', 'DE', 'ID', 'IN'], ['US'], { isCode: true }); // Arkansas, Delaware, Idaho and Indiana, too
add(['Georgia'], ['US']);
for (const [country, places] of Object.entries(PLACES)) {
  const code = countryCode(country);
  if (code) add(places.filter((w) => !w.startsWith(',')), [code], { isCity: true });
}

/** The two letters of a country's name, or null when it isn't one we know. */
export function countryCode(name) {
  const found = words.get(stripAccents(countryName(name ?? '')).toLowerCase()) ?? words.get(stripAccents(name ?? '').trim().toLowerCase());
  return found && !found.isCity && found.in.size === 1 ? [...found.in][0] : { Georgia: 'GE' }[name] ?? null;
}

/** The places of a location, one by one: "Berlin, Germany; Remote, Spain" has two, "India, Pakistan, Chile" three. */
export function eachPlace(location) {
  return String(location ?? '').split(PLACE_END).map((p) => p.trim()).filter(Boolean).flatMap((part) => {
    const names = part.split(',').map((w) => w.trim()).filter(Boolean);
    const codes = new Set(names.map((w) => countryCode(w)));
    return names.length > 1 && codes.size === names.length && !codes.has(null) ? names : [part];
  });
}
const PLACE_END = /[;|•\n]|\s\/\s|\s+or\s+/;

const WORD_RE = new RegExp(`(?<![\\p{L}\\p{N}])(?:${[...words.keys()].sort((a, b) => b.length - a.length).map(escapeRe).join('|')})(?![\\p{L}\\p{N}])`, 'giu');
const REMOTE = /(?<![\p{L}\p{N}])(?:remote|remotely|anywhere)(?![\p{L}\p{N}])/iu;
const EVERYWHERE = /(?<![\p{L}\p{N}])(?:worldwide|world|global|globally|international|internationally)(?![\p{L}\p{N}])/iu;
/** Words that don't change where a job is. Whatever else is left over, this file doesn't understand. */
const FILLER = /(?<![\p{L}\p{N}])(?:remote|remotely|anywhere|only|within|in|the|and|or|from|across|based|friendly|first|fully|full|100|travel|required|job|position|role|country|countries|states?|region)(?![\p{L}\p{N}])/giu;

/** The places in one part of a location, and what is left of it without them: { places: [{ in, isCity, at }], rest }. */
function read(part) {
  const places = [];
  const rest = part.replace(WORD_RE, (word, at) => {
    const known = words.get(word.toLowerCase());
    if (known.isCode && word !== word.toUpperCase()) return word;
    places.push({ ...known, at });
    return ' ';
  });
  return { places, rest: rest.replace(FILLER, ' ').replace(/[^\p{L}\p{N}]+/gu, '') };
}

/**
 * Whether a remote job is only for people somewhere else: null when it may be open to somebody in `home`
 * (a country's name), or { hasOffice } with whether it names a city to work in as well.
 * `homeCities` are the cities that mean the home country.
 */
export function remoteElsewhere({ location, workMode }, home, homeCities = []) {
  const code = countryCode(home);
  const text = stripAccents(location).trim();
  if (!code || !text || (workMode !== 'remote' && !REMOTE.test(text))) return null;
  const lower = text.toLowerCase();
  if (homeCities.some((c) => c && lower.includes(stripAccents(c).toLowerCase()))) return null;

  let hasOffice = false;
  for (const part of text.split(PLACE_END).filter((p) => /[\p{L}\p{N}]/u.test(p))) {
    const { places, rest } = read(part);
    if (EVERYWHERE.test(part) || rest || !places.length) return null; // open to all, not understood, or just "Remote"
    if (places.some((p) => p.in.has(code))) return null;
    // "London, Remote in the UK" has an office. "Remote, London" and "Berlin (Remote)" don't.
    const remoteAt = part.search(REMOTE);
    const isInBrackets = remoteAt > 0 && /\(\s*$/.test(part.slice(0, remoteAt));
    // "US-Remote, Chicago, Seattle" lists offices.
    const cities = places.filter((p) => p.isCity);
    if (cities.length > 1 || cities.some((p) => remoteAt < 0 || (p.at < remoteAt && !isInBrackets))) hasOffice = true;
  }
  return { hasOffice };
}

/**
 * Whom a remote job is for: 'home' when its place names your country or city, 'anywhere', 'elsewhere', or
 * 'unclear', like "Remote" or "EMEA". Null when it isn't remote.
 */
export function remoteReach({ location, workMode }, home, homeCities = []) {
  const text = stripAccents(location ?? '').trim();
  if (workMode !== 'remote' && !REMOTE.test(text)) return null;
  const code = countryCode(home);
  const lower = text.toLowerCase();
  if (homeCities.some((c) => c && lower.includes(stripAccents(c).toLowerCase()))) return 'home';
  if (code && read(text).places.some((p) => p.in.size === 1 && p.in.has(code))) return 'home';
  if (EVERYWHERE.test(text) || /\banywhere\s*(?:$|[,;(|]|in the world)/i.test(text)) return 'anywhere';
  return remoteElsewhere({ location, workMode }, home, homeCities) ? 'elsewhere' : 'unclear';
}

/** Whether a country, by its two letters, is in a region like "europe" or "americas-europe". Null for a region this file doesn't know. */
export function inRegion(code, region) {
  const parts = String(region).split(/-(?=europe|americas)/).map((part) => words.get(part) ?? words.get(part.replace('-', ' ')));
  return parts.every(Boolean) ? parts.some((p) => p.in.has(code)) : null;
}

// "We hire globally", and not "a fully remote, globally distributed team", "customers worldwide" or "work from
// anywhere for four weeks a year".
const HIRES_ANYWHERE = [
  /\blocation:?\s*(?:100%\s*|fully\s*)?remote\s*[-–—,:(]*\s*(?:worldwide|global(?:ly)?|anywhere(?! in (?!the world)))\b/i,
  /\b(?:we|and|to|who|that)\s+(?:also\s+)?(?:hire|recruit|employ)s?(?:\s+(?:people|talent|engineers|teammates|team members|employees))?\s+(?:from\s+)?(?:globally|worldwide|internationally|anywhere|all over the world|around the world|across the (?:globe|world))\b/i,
  /\bhiring\s+(?:(?:people|talent|engineers)\s+)?(?:from\s+)?(?:globally|worldwide|internationally|anywhere in the world|all over the world|around the world)\b/i,
  /\b(?:open to|accept(?:ing)?|welcome|consider(?:ing)?)\s+(?:candidates|applicants|applications|people)\s+(?:from\s+)?(?:anywhere|worldwide|globally|all over the world|around the world)\b(?!\s+(?:in|within)\s+(?!the\s+world\b))/i,
  /\b(?:100%|fully)\s+remote,?\s+(?:worldwide|globally|from anywhere in the world|anywhere in the world)\b(?![\s-]+(?:distributed|dispersed|spread))/i,
];
/** The words of a posting that say it hires everywhere, or null. */
export function saysAnywhere(description) {
  for (const re of HIRES_ANYWHERE) {
    const found = re.exec(String(description ?? ''));
    if (found) return found[0].replace(/\s+/g, ' ').replace(/^(?:and|to|who|that)\s+/i, '');
  }
  return null;
}
