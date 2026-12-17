import { activeRules } from './rules.js';
import { classifyRole } from './relevance.js';
import { normalizeCompany } from './ranking.js';
import { DEFAULT_PROFILE } from './candidate.js';
import { placesOf, shortName } from './countries.js';
import { eachPlace, remoteElsewhere, saysAnywhere } from './regions.js';
import { offersRelocation } from './visa.js';
import { anyWord, stripAccents } from './words.js';

// Title and location patterns come from the filter_rules table (src/rules.js), hidden
// companies from company_flags, and the home-country rules from the candidate profile.
const REMOTE_RE = /(?<![\p{L}\p{N}])(remote|worldwide|anywhere)(?![\p{L}\p{N}])/iu;
/** "Senior Backend Developer (Fully Remote, Worldwide)": its place is only where the company is. */
const ANYWHERE_TITLE = /(?<![\p{L}\p{N}])(?:worldwide|(?:work|remote)\s+(?:from\s+)?anywhere|anywhere in the world|global(?:ly)? remote|remote[\s,(-]+global(?:ly)?)(?![\p{L}\p{N}])/iu;

const WORLD_MONEY = new Set(['USD', 'EUR', 'GBP', 'CHF', 'CAD', 'AUD', 'NZD', 'SGD', 'SEK', 'NOK', 'DKK', 'JPY', 'ILS', 'HKD', 'AED']);

const homeCache = new WeakMap();
function homeRules(profile) {
  let rules = homeCache.get(profile);
  if (!rules) {
    rules = {
      country: anyWord([profile.homeCountry]),
      cities: anyWord(profile.homeCountryCities || []),
      onsite: anyWord(profile.onsiteCities || []),
      // In a location these mean the country; in a text, "Nice" and "us" are words too.
      places: anyWord(placesOf(profile.homeCountry)),
      short: anyWord([shortName(profile.homeCountry)], 'u'),
    };
    homeCache.set(profile, rules);
  }
  return rules;
}

/**
 * Whether a remote job only hires where you don't live and couldn't go: it offers no visa or move and names no
 * office, or you don't want to relocate. One whose text says "we hire globally" stays, and its block says to ask.
 */
function isOutOfReach(job, profile) {
  // Every place it was put up for, one a line: the same title can be open in the US and in Asia.
  const location = [job.location, job.places].filter(Boolean).join('\n');
  const elsewhere = remoteElsewhere({ location, workMode: job.workMode }, profile.homeCountry, profile.homeCountryCities);
  if (!elsewhere || ANYWHERE_TITLE.test(job.title) || saysAnywhere(job.description)) return false;
  if (!profile.openToRelocation) return true;
  return profile.needsVisaAbroad && !elsewhere.hasOffice && job.visaSignal !== 'sponsors_visa' && !offersRelocation(job.description);
}

/**
 * ctx.hiddenCompanies: Set of normalized company names to reject.
 * ctx.minSalaryUsd: jobs whose known maximum salary is below this are rejected.
 * ctx.otherRegions: false keeps remote jobs that only hire somewhere else.
 * ctx.profile: the candidate profile (src/candidate.js), for the home-country rules.
 */
export function filterJob(job, { hiddenCompanies = new Set(), minSalaryUsd = 0, otherRegions = true, profile = DEFAULT_PROFILE } = {}) {
  const rules = activeRules();
  if (hiddenCompanies.has(normalizeCompany(job.company))) {
    return { keep: false, status: 'rejected', reason: `company hidden: ${job.company}` };
  }

  const excluded = rules.title_exclude && (job.title || '').match(rules.title_exclude);
  if (excluded) {
    return { keep: false, status: 'rejected', reason: `excluded role keyword: ${excluded[0].toLowerCase()}` };
  }

  // Open in India and in Germany: only a job whose every place is excluded goes.
  const places = eachPlace([job.location, job.places].filter(Boolean).join('\n'));
  if (rules.location_exclude && places.length && places.every((place) => rules.location_exclude.test(place))) {
    return { keep: false, status: 'rejected', reason: `excluded location: ${job.location}` };
  }

  const verdict = classifyRole(job.title, job.tags || [], job.description || '');
  if (!verdict.keep) {
    return { keep: false, status: 'rejected', reason: verdict.reason };
  }

  const home = homeRules(profile);
  const loc = stripAccents(job.location);
  const head = `${loc} ${stripAccents((job.description || '').slice(0, 800))}`;
  const isHomeJob = [[home.country, head], [home.cities, head], [home.places, loc], [home.short, loc]].some(([re, text]) => re?.test(text));

  if (profile.needsVisaAbroad && job.visaSignal === 'no_sponsorship' && !isHomeJob) {
    return { keep: false, status: 'rejected', reason: `JD excludes visa sponsorship and role is not ${profile.homeCountry}-based` };
  }

  if (otherRegions && !isHomeJob && isOutOfReach(job, profile)) {
    return { keep: false, status: 'rejected', reason: `remote, but not from ${profile.homeCountry}: ${job.location}` };
  }

  // A job in another city of the home country is only worth it when it's remote.
  if (home.onsite && home.cities?.test(loc) && !home.onsite.test(loc) && job.workMode !== 'remote' && !REMOTE_RE.test(`${loc} ${job.title}`)) {
    return { keep: false, status: 'rejected', reason: `${profile.homeCountry} job outside ${profile.onsiteCities.join(' or ')}: ${job.location}` };
  }

  // The minimum is in dollars. Pay at home in a currency of its own can't be held against it: 400,000 rupees a month is good pay in Lahore.
  const isLocalPay = isHomeJob && !WORLD_MONEY.has(job.salaryCurrency ?? 'USD');
  if (minSalaryUsd && !isLocalPay && job.salaryMaxUsd != null && job.salaryMaxUsd < minSalaryUsd) {
    return { keep: false, status: 'rejected', reason: `salary max $${job.salaryMaxUsd.toLocaleString()} < threshold $${minSalaryUsd.toLocaleString()}` };
  }

  return { keep: true, status: 'kept', reason: null };
}
