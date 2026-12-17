// What a posting comes down to, for the quick score: the part that says what it asks for, however far down it
// stands, and what Navlen can read from the whole text without AI. A cheap model that only saw the first lines
// gave 90 points to jobs whose last lines ask for ten years of Java.
import { countriesIn } from './countries.js';
import { gapsIn, mostFor } from './gaps.js';
import { countryCode, remoteReach, saysAnywhere } from './regions.js';
import { sentencesOf } from './visa.js';

const ASKS = /^(?:[^\p{L}]*)(?:(?:the |your |our |key |main |basic |minimum |required |technical |job |core |essential |preferred |desired |professional )*(?:requirements?|qualifications?|skills?|experience|profile|background|must[- ]haves?|tech(?:nology)? stack|expertise|competenc\w+)\b|what (?:you|we|you'll|you’ll)\b.{0,30}\b(?:bring|need|have|look|offer us|expect|require)|(?:who|what) (?:you are|we(?:'|’)?(?:re| are) looking for)|about you\b|you(?:'|’)?(?:ll)? (?:have|bring|are|should|might|may|must)\b|(?:we(?:'|’)?re |we are )?looking for|(?:dein|ihr|das bringst|was du|was sie|anforderung|voraussetzung|qualifikation|profil|kenntnisse)|(?:votre |ton |le )?profil|(?:jouw|wat breng|wie ben|functie-?eisen)|(?:requisitos|requisiti|wymagania|twój profil|perfil))/iu;
const isHeading = (line) => line.length <= 80 && line.split(/\s+/).length <= 10 && !/[.!?;,]$/.test(line);

/** What LinkedIn puts below a posting. Its "Entry level" is often wrong: the same posting asks for four years. */
const SITE_LABELS = /\bshow less\s+seniority level\s+(?:not applicable|internship|entry level|associate|mid-senior level|director|executive)\b/gi;

/** The start of a posting and the part that says what it asks for, in at most `max` characters. */
export function whatItAsks(description, max = 2800) {
  const text = String(description ?? '').replace(SITE_LABELS, ' ').replace(/[^\S\n]+/g, ' ').trim();
  if (text.length <= max) return text.replace(/\s*\n\s*/g, '\n');
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
  let at = 0;
  let from = -1;
  const starts = [];
  for (const line of lines) {
    if (isHeading(line) && ASKS.test(line)) starts.push(at);
    at += line.length + 1;
  }
  const flat = lines.join('\n');
  const intro = Math.round(max * 0.3);
  from = starts.find((s) => s > intro) ?? -1;
  if (from < 0 || from < max * 0.4) return flat.slice(0, max);
  return `${flat.slice(0, intro)} […]\n${flat.slice(from, from + max - intro)}`;
}

// --- languages you would have to speak -----------------------------------------------------------------------

const LANGUAGES = {
  German: 'german|deutsch(?:kenntnisse|e sprache)?|deutschkenntnisse', French: 'french|français|anglais et français', Dutch: 'dutch|nederlands(?:e taal)?', Spanish: 'spanish|español', Italian: 'italian|italiano',
  Portuguese: 'portuguese|português', Polish: 'polish|polski(?:ego)?', Swedish: 'swedish|svenska', Danish: 'danish|dansk', Norwegian: 'norwegian|norsk', Finnish: 'finnish', Czech: 'czech',
  Japanese: 'japanese', Mandarin: 'mandarin|chinese', Korean: 'korean', Arabic: 'arabic', Hebrew: 'hebrew', Turkish: 'turkish', Russian: 'russian', Hindi: 'hindi', Urdu: 'urdu',
};
const LEVEL = /\b(?:fluen\w+|native|proficien\w+|business[- ]level|working knowledge|mother tongue|[BC][12]\b|required|must|speak\w*|spoken|verhandlungssicher\w*|fließend\w*|flie(?:ss|ß)end|muttersprach\w*|sehr gute|gute|courant|maîtrise|bilingue|vloeiend|goede beheersing|fluido|fluent\w*|biegł\w*|language skills?|in (?:word|wort) (?:and|und))/iu;
const EXTRA = /\b(?:plus|bonus|nice to have|advantage\w*|asset|preferred|desirable|ideally|von vorteil|wünschenswert|un plus|atout|pré|optional|not required|or (?:english|another))\b/i;
const languageRes = Object.entries(LANGUAGES).map(([name, words]) => [name, new RegExp(`(?<!\\p{L})(?:${words})(?!\\p{L})`, 'iu')]);

/** Words that stand in nearly every sentence of a language and in hardly any of another. */
const COMMON = {
  German: /(?<!\p{L})(?:und|wir|mit|für|dich|deine?|sind|bei|auf|eine[rnms]?|nicht|oder|werden|unsere[rnms]?)(?!\p{L})/giu,
  French: /(?<!\p{L})(?:et|nous|vous|avec|pour|des|les|une|dans|votre|notre|sur|vos|aux)(?!\p{L})/giu,
  Dutch: /(?<!\p{L})(?:het|een|wij|jij|voor|met|je|onze|zijn|van|en|wat|bij|ook|jouw)(?!\p{L})/giu,
  Spanish: /(?<!\p{L})(?:los|las|una|para|con|nuestro|nuestra|experiencia|y|del|que|en|por)(?!\p{L})/giu,
  Italian: /(?<!\p{L})(?:il|della|per|con|che|una|nostro|di|sono|del|delle|gli|nel)(?!\p{L})/giu,
  Portuguese: /(?<!\p{L})(?:com|para|uma|você|nosso|não|em|dos|das|são|experiência|e)(?!\p{L})/giu,
  Polish: /(?<!\p{L})(?:oraz|się|jest|dla|nie|w|z|na|do|pracy|doświadczenie)(?!\p{L})/giu,
  Swedish: /(?<!\p{L})(?:och|att|vi|som|för|med|är|till|av|din|ett)(?!\p{L})/giu,
};
/** The language a posting is written in, when that isn't English. */
export function writtenIn(description) {
  const text = String(description ?? '').slice(0, 4000);
  const words = text.match(/\p{L}+/gu)?.length ?? 0;
  if (words < 40) return null;
  const [name, share] = Object.entries(COMMON).map(([lang, re]) => [lang, (text.match(re)?.length ?? 0) / words]).sort((a, b) => b[1] - a[1])[0];
  return share > 0.12 ? name : null;
}

const nameOfLanguage = new Intl.DisplayNames('en', { type: 'language' });
const CALLED = { Chinese: 'Mandarin', 'Norwegian Bokmål': 'Norwegian' };
const ALSO_SPOKEN = { CH: ['French', 'Italian'], BE: ['French'] };
/** The languages people speak in a country: nobody in Germany writes "German" on their resume. */
function languagesOf(country) {
  const code = countryCode(country);
  if (!code) return [];
  const name = nameOfLanguage.of(new Intl.Locale(`und-${code}`).maximize().language);
  return [CALLED[name] ?? name, ...(ALSO_SPOKEN[code] ?? [])];
}

/** Whether you speak a language: your resume names it, or it's the one of the country you live in. */
const speaks = (name, resume, home) => new RegExp(`(?<!\\p{L})${name}(?!\\p{L})`, 'iu').test(JSON.stringify(resume ?? {})) || languagesOf(home).includes(name);

/** Languages a posting requires that you don't speak, as far as your resume and your country (`home`) tell: ["German"]. */
export function languagesAsked(description, resume, home) {
  const sentences = String(description ?? '').split(/(?<=[.!?;])\s+|\n/);
  return languageRes
    .filter(([, re]) => sentences.some((s) => re.test(s) && LEVEL.test(s) && !EXTRA.test(s)))
    .map(([name]) => name)
    .filter((name) => !speaks(name, resume, home));
}

/** The languages a job needs that you don't speak: those it requires, or else the one it is written in. */
export function languagesNeeded(job, resume, home) {
  const asked = languagesAsked(job.description, resume, home);
  if (asked.length) return asked;
  const written = writtenIn(job.description);
  return written && !speaks(written, resume, home) ? [written] : [];
}

// --- years ----------------------------------------------------------------------------------------------------

const YEARS = /\b(\d{1,2})\s*(?:\+|plus)?\s*(?:(?:-|–|to|and|à|et|bis|und|tot|en|a|y)\s*\d{1,2})?\s*\+?\s*(?:years?|yrs|jahre|ans|jaar|años)\b(?=.{0,60}\b(?:experience|erfahrung|expérience|ervaring|experiencia|professional|engineering|developing|building|working|hands-on|industry|software)\b)/giu;
/** The most years of experience a posting asks for, or null. "Our 20 years in business" is not among them. */
export function yearsAsked(description) {
  const found = [...String(description ?? '').matchAll(YEARS)]
    .filter((m) => !/\b(?:we|our|company|founded|for over|combined|after|since|depuis|seit)\b[^.]{0,30}$/i.test(String(description).slice(Math.max(0, m.index - 40), m.index)))
    .map((m) => Number(m[1])).filter((n) => n <= 20);
  return found.length ? Math.max(...found) : null;
}

// --- can you get it at all ---------------------------------------------------------------------------------------

/** The most a job can score that needs a language you don't speak, or a home you don't have, whatever else fits. */
export const OUT_OF_REACH = 55;

const LIVES = String.raw`(?:live|living|reside|residing|based|located)`;
const PEOPLE = String.raw`\b(?:you|candidates?|applicants?|applications?|people|talent|engineers?|developers?)\b`;
const LOCALS_ONLY = [
  new RegExp(String.raw`(?:^\W*|${PEOPLE}.{0,60})\b(?:already|currently)\s+(?:be\s+)?${LIVES}\s+in\b`, 'i'),
  new RegExp(String.raw`^\W*you\s+(?:must\s+)?(?:live|reside)\s+in\b`, 'i'),
  new RegExp(String.raw`\bonly\b.{0,60}${PEOPLE}.{0,40}\b${LIVES}\s+(?:in|within)\b`, 'i'),
  /\b(?:not|unable|cannot|can't|don't|won't)\b.{0,40}\b(?:applications?|applicants?|candidates?)\b.{0,40}\boutside\b/i,
];
/** "Based in Berlin or willing to move", "if you live in Paris", and pay that only counts for some. */
const NOT_ONLY = /\bif\b|\brelocat|\bwilling to move\b|\b(?:salary|pay|compensation)\b/i;

/** Whether a job abroad only takes people who live there already: "You currently live in the Netherlands". */
export function localsOnly(job, home) {
  const place = [job.location, job.places].filter(Boolean).join('; ');
  if (place.includes(home) || countriesIn(place).includes(home)) return false;
  return sentencesOf(job.description ?? '').some((s) => LOCALS_ONLY.some((re) => re.test(s)) && !NOT_ONLY.test(s) && !s.includes(home));
}

/** Where a job can be done from, seen from your country (src/regions.js). */
const reachOf = (job, profile) => remoteReach({ location: [job.location, job.places].filter(Boolean).join('; '), workMode: job.workMode }, profile.homeCountry, profile.homeCountryCities);
/** A remote job that names your country or the whole world. */
export const isOpenToYou = (job, profile) => ['home', 'anywhere'].includes(reachOf(job, profile));

/** The most a job can score, from what its text says. A small model is told the same, and doesn't always listen. */
export function mostPossible(job, { resume, profile }) {
  const isElsewhere = reachOf(job, profile) === 'elsewhere' && !saysAnywhere(job.description) && job.visaSignal !== 'sponsors_visa';
  const isOut = isElsewhere || languagesNeeded(job, resume, profile.homeCountry).length > 0 || localsOnly(job, profile.homeCountry);
  return Math.min(isOut ? OUT_OF_REACH : 100, mostFor(gapsIn(job, resume).required.length));
}

// --- all of it, for a prompt ------------------------------------------------------------------------------------

/** What is known of a job before any AI reads it, as short lines. Only what the text says: what isn't there isn't said. */
export function knownFacts(job, { resume, profile }) {
  const out = [];
  if (job.visaSignal === 'no_sponsorship') out.push("says it doesn't sponsor visas");
  if (job.visaSignal === 'sponsors_visa') out.push('offers visa sponsorship');
  const reach = reachOf(job, profile);
  const says = reach === 'elsewhere' && saysAnywhere(job.description);
  if (says) out.push(`its place doesn't include ${profile.homeCountry}, but the text says "${says}"`);
  else if (reach === 'elsewhere') out.push(`remote, but only from places that don't include ${profile.homeCountry}`);
  if (reach === 'home' || reach === 'anywhere') out.push(`open to ${reach === 'home' ? profile.homeCountry : 'the whole world'}`);
  if (localsOnly(job, profile.homeCountry)) out.push('only takes people who already live there');
  const missing = gapsIn(job, resume).required.slice(0, 8);
  if (missing.length) out.push(`required and not in the resume: ${missing.join(', ')}`);
  const years = yearsAsked(job.description);
  if (years && resume.yearsOfExperience && years > Number(resume.yearsOfExperience)) out.push(`asks for ${years} years of experience`);
  const asked = languagesAsked(job.description, resume, profile.homeCountry);
  if (asked.length) out.push(`requires ${asked.join(' and ')}`);
  else for (const name of languagesNeeded(job, resume, profile.homeCountry)) out.push(`written in ${name}`);
  return out;
}
