// What a posting says about visas, moving and where the work is done. Every sentence is read for itself: "not
// eligible for relocation assistance" and "relocation assistance" share their words and mean the opposite.

/** The sentences and list items of a text. */
export const sentencesOf = (text) => String(text ?? '')
  .split(/\n+|(?<=[.!?])\s+(?=[\p{Lu}\d"“*•\[(])|\s*;\s+/u)
  .map((s) => s.replace(/\s+/g, ' ').trim())
  .filter(Boolean);

const NOT = /\b(?:no|not|non|never|unable|cannot|can['’]?t|won['’]?t|don['’]?t|doesn['’]?t|aren['’]?t|isn['’]?t|without|nor|neither|unavailable)\b/i;
/** "We aren't able to sponsor visas for every role": it does for some. */
const NOT_ALWAYS = /\b(?:every|all|each|guarantee\w*|always)\b/i;

// --- visas ---------------------------------------------------------------------------------------------

const VISA = String.raw`(?:visas?|immigration|work[- ]permits?|work authori[sz]ations?|h-?1-?b|tn visas?|blue cards?)`;
/** "Sponsor" alone is also a conference, a health plan or a hacker group. */
const SPONSORSHIP = new RegExp(String.raw`\b${VISA}\b.{0,80}\bsponsor|\bsponsor\w*\b.{0,80}\b${VISA}\b|\b(?:employer|company|employment|immigration|now or in the future).{0,30}\bsponsorship\b|\b(?:offer|provide|require|need|without|no)\w*\s+(?:\w+\s+){0,3}sponsorship\b(?!\s+(?:for an export|deals?|packages?|opportunit))|\bsponsorship\s+(?:is|will be)?\s*(?:not\s+)?(?:available|offered|provided|possible)\b|\b(?:not|unable to|cannot|able to|will|happy to|willing to|do|does)\s+sponsor\b(?!\s+(?:events?|conferences?|teams?|projects?))`, 'i');
const HELPS_WITH_VISA = new RegExp(String.raw`\b(?:visa|immigration|work[- ]permit)\s+(?:support|assistance|help)\b|\b(?:help|support|assist)\w*\b.{0,30}\b(?:visas?|work[- ]permits?)\b|\brelocation\b.{0,60}\bvisas?\b|\b(?:skilled worker|tier 2) visa\b`, 'i');
/** Questions of the form, cut-off sentences, the credit card, and work about visas: a paralegal who prepares H-1B forms. */
const ABOUT_YOU = /\?$|^(?:\.{2,}|…)|\bmastercard\b|\b(?:will|do|would) you\b|\b(?:prepare|review|draft|file|filing|process)\w*\b.{0,40}\b(?:h-?1-?b|visa|lca|petitions?)\b/i;

const MUST_BE_ALLOWED = new RegExp([
  String.raw`\b(?:must|need to|required to|only)\b.{0,60}\b(?:authori[sz]ed|eligible|entitled|legally able|permitted)\s+to\s+work\b`,
  String.raw`\b(?:must|need|requires?|required|already)\b.{0,50}\b(?:work(?:ing)?\s+(?:authori[sz]ation|permit|visa)|right to work)\b`,
  String.raw`\b(?:u\.?s\.?|uk|eu|canadian|australian)\s+(?:citizen(?:ship)?|residen(?:t|cy))s?\s+(?:only|(?:is\s+)?required)\b`,
  String.raw`\bmust\s+be\s+(?:an?\s+)?(?:u\.?s\.?|uk|eu|canadian|australian)\s+(?:citizen|national|permanent resident)`,
  String.raw`\bcitizen(?:ship)?\s*/\s*visa only\b`,
].join('|'), 'i');
/** Remote jobs ask for the right to work where you already live, and "US-based candidates" aren't the only ones. */
const WHERE_YOU_LIVE = /\b[\w.]+-based (?:candidates|applicants|employees)\b|\b(?:their|your) (?:own )?(?:location|country|home|place|local)\b|\b(?:where|which) (?:you|they)(?:['’]re| are)? (?:live|reside|based|located)\b|\bcountry of residence\b/i;

/** What a posting says about sponsoring a visa: 'sponsors_visa', 'no_sponsorship' or 'unknown'. */
export function detectVisaSponsorship(text) {
  let offers = false;
  for (const s of sentencesOf(text)) {
    if (s.length > 1500) continue; // a whole posting in one line: which words belong together, nobody knows
    const isSponsorship = SPONSORSHIP.test(s);
    if (isSponsorship || HELPS_WITH_VISA.test(s)) {
      if (ABOUT_YOU.test(s)) continue;
      const rest = s.replace(/\brelocation\b[^.,;]{0,40}\bbut\b|\b(?:not|no)\b[^.,;]{0,40}\brelocation\b[^.,;]{0,40}\bbut\b/i, ''); // "no relocation, but we help with the visa"
      if (!NOT.test(rest)) offers = true;
      else if (isSponsorship && !NOT_ALWAYS.test(rest)) return 'no_sponsorship';
    } else if (MUST_BE_ALLOWED.test(s) && !WHERE_YOU_LIVE.test(s)) return 'no_sponsorship';
  }
  return offers ? 'sponsors_visa' : 'unknown';
}

const RELOCATION = /\brelocation\s+(?:assistance|package|support|bonus|allowance|budget|costs?|expenses?|help)\b|\b(?:help|support|assist)\w*\b.{0,30}\brelocat(?:e|ion)\b|\b(?:offer|provide|pay|cover)\w*\b.{0,30}\brelocation\b/i;
const MAY_BE = /\bdomestic\b|\binsert whether\b/i;
/** Whether the employer helps people move. It isn't a visa, but a job that is only remote doesn't offer it. */
export const offersRelocation = (text) => sentencesOf(text).some((s) => s.length <= 1500 && RELOCATION.test(s) && !NOT.test(s) && !MAY_BE.test(s));

// --- remote, hybrid or in an office ----------------------------------------------------------------------

const REMOTE_WORD = /(?<![\p{L}\p{N}])(?:remote|remotely|work from home|worldwide|anywhere)(?![\p{L}\p{N}])/iu;
const HYBRID_WORD = /(?<![\p{L}\p{N}])hybrid(?![\p{L}\p{N}])/iu;
const ONSITE_WORD = /(?<![\p{L}\p{N}])(?:on-?\s?site|in-?\s?office)(?![\p{L}\p{N}])/iu;

/** What recruiters tag a posting with for LinkedIn. */
const TAG = /#LI-(remote|hybrid|on-?site)\b/i;
const EITHER = /\bhybrid\s*(?:\/|or|,)\s*(?:fully\s+)?remote\b|\bremote\s*(?:\/|or|,)\s*hybrid\b/i;

const KIND = String.raw`(?:role|position|job|opportunity|team|work(?:ing|place)?|contract|model|set-?up|schedule|arrangement|basis|environment|company|employment|attendance|approach|presence|collaboration)`;
/** Hybrid work, and not a hybrid cloud or hybrid apps. */
const HYBRID = new RegExp(String.raw`\bhybrid\s*(?:/\s*remote\s*)?(?:remote\s+|flexible\s+|office\s+|onsite\s+)?${KIND}\b|\b(?:${KIND}|modell?|arbeitsmodell|location|work mode|workplace type)\s*(?:is|:|-|–)?\s*(?:a\s+)?hybrid\b(?!\s+(?:cloud|app|mobile|search|infra|and cloud|multi))|[(|–-]\s*hybrid\s*(?:[,)|:.]|$)|\bhybrid:|\bhybrid[- ]office\b|\bhybrid\s*[-–(,:]\s*(?:\d|minimum|min|up to)|\b(?:\d|one|two|three|four)(?:\s*[-–]\s*\d|\s+to\s+\w+)?\+?\s+days?\s+(?:a|per|each|in the|in|at the|/)?\s*(?:week\s+)?(?:in|at|from|on)[- ](?:the\s+|our\s+)?(?:\w+\s+)?(?:office|site|person|hub)`, 'i');
const ONSITE = new RegExp(String.raw`\b(?:on-?\s?site|in-?\s?office|in-?\s?person)\s+(?:only\b|${KIND}\b|five|5|full|in\s+the\s+\w+\s+office)|[(|]\s*on-?\s?site\s*[)|]|\bfull[- ]time,?\s+on-?\s?site\b|\b(?:fully|100%|5 days(?: a week)?|five days(?: a week)?|is|location:|\()\s*(?:an?\s+)?(?:on-?\s?site|in-?\s?office|in-?\s?person)\b`, 'iu');
const REMOTE = new RegExp(String.raw`\b(?:fully|100\s?%|completely|entirely)[- ]remote\b|\bremote(?:-|\s)(?:first|only)\b|\bremote\s+(?:role|position|job|opportunity|contract)\b|\b(?:role|position|job|location|work mode|workplace type)\s*(?:is|:)\s*(?:an?\s+)?(?:fully\s+)?remote\b|\bwork\s+(?:fully\s+)?(?:remotely\s+)?from\s+anywhere\b`, 'i');
/** "In-person four days per week", "from our offices on Mondays and Thursdays": some days there, so the others at home. */
const AT_OFFICE = String.raw`(?:offices?|in-?\s?office|in-?\s?person|on-?\s?site)`;
const OFFICE_DAYS = new RegExp(String.raw`\b${AT_OFFICE}\b[^.;]{0,50}\b(?:[1-4]|one|two|three|four)(?:\s*(?:[-–]|to|or)\s*(?:[2-4]|two|three|four))?\+?\s+(?:full\s+)?days?\s*(?:a|per|each|/)\s*week\b|\b(?:[1-4]|one|two|three|four)\+?\s+days?\s*(?:a|per|each|/)\s*week\b[^.;]{0,30}\b${AT_OFFICE}\b|\b${AT_OFFICE}\b[^.;]{0,40}\b(?:on\s+|of\s+)(?:mon|tues|wednes|thurs|fri)days?\b`, 'i');
const FULL_WEEK = new RegExp(String.raw`\b${AT_OFFICE}\s+(?:5|five)\s+(?:full\s+)?days\b|\b(?:5|five)\s+days\s*(?:a|per|each|/)\s*week\s+(?:in|at|from)\s+(?:the\s+|our\s+)?${AT_OFFICE}\b`, 'i');
/** What comes with an office says nothing about how often you're in it: "Commuter benefits (in-office only)". */
const PERK = /\b(?:benefits?|reimbursements?|stipend|amenities|perks?|lunch(?:es)?|snacks?|meals?)\b/i;
/** A perk, the customers, or a company where some jobs are remote: "four weeks a year", "from anywhere in the world". */
const NOT_THE_JOB = /\b(?:weeks?|days?|months?)\b.{0,40}\b(?:year|annually|per annum)\b|\bnot (?:a )?(?:fully )?remote\b|\bremote-only company\b|\bbut this role\b/i;

/** Where the work is done: 'remote', 'hybrid', 'onsite' or 'unknown'. What the place or the title says counts for more than the text. */
export function detectWorkMode(location, description, title = '') {
  for (const place of [location, title]) {
    const said = String(place ?? '');
    if (HYBRID_WORD.test(said) && REMOTE_WORD.test(said)) return 'remote'; // "Hybrid in Porto or remote": you can
    if (HYBRID_WORD.test(said) && (place === location || !/hybrid\s+(?:cloud|app|mobile)/i.test(said))) return 'hybrid';
    if (REMOTE_WORD.test(said)) return 'remote';
    if (ONSITE_WORD.test(said)) return 'onsite';
  }
  const text = String(description ?? '');
  const tag = TAG.exec(text)?.[1].toLowerCase();
  if (tag === 'remote' || tag === 'hybrid') return tag;
  let found = 'unknown';
  for (const s of sentencesOf(text.slice(0, 5000))) {
    if (EITHER.test(s)) return 'remote';
    if (FULL_WEEK.test(s)) return 'onsite';
    if (HYBRID.test(s) || (OFFICE_DAYS.test(s) && !PERK.test(s))) return 'hybrid';
    if (found === 'unknown' && REMOTE.test(s) && !NOT_THE_JOB.test(s)) found = 'remote';
    else if (found === 'unknown' && ONSITE.test(s) && !PERK.test(s)) found = 'onsite';
  }
  return found === 'unknown' && tag ? 'onsite' : found;
}
