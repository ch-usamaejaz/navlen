// Labels, dates and small text helpers shared by the components.
import { ref } from 'vue';

// --- the structured score breakdown -----------------------------------------------------------

/** The profile's country, so "home_country" can read "In South Africa". Set once the profile loads. */
export const homeCountry = ref(null);

const LABELS = {
  seniorityFit: { match: 'Right level', too_junior: 'Below your level', too_senior: 'Above your level', unclear: 'Level unclear' },
  visaOutlook: {
    not_needed: 'No visa needed', offered: 'Sponsorship offered', likely: 'Sponsorship likely',
    unlikely: 'Sponsorship unlikely', excluded: 'No sponsorship', unclear: 'Visa unclear',
  },
  locationFit: {
    remote_worldwide: 'Remote worldwide', home_country: 'In your country', relocation: 'Relocation',
    region_locked: 'Region-locked remote', unclear: 'Location unclear',
  },
};

export function label(field, value) {
  if (field === 'locationFit' && value === 'home_country' && homeCountry.value) return `In ${homeCountry.value}`;
  return LABELS[field]?.[value] ?? String(value ?? '');
}

export const STATUS_LABELS = {
  new: 'New', interested: 'Interested', applied: 'Applied', interviewing: 'Interviewing',
  offer: 'Offer', rejected_by_employer: 'Rejected', no_answer: 'No answer', skipped: 'Skipped',
};

// --- stages ----------------------------------------------------------------------------------------

/** The map's districts, in the order of the route. */
export const STAGES = [
  { key: 'found', label: 'Found' },
  { key: 'ready', label: 'Ready' },
  { key: 'applied', label: 'Applied' },
  { key: 'interviewing', label: 'Interviewing' },
  { key: 'offer', label: 'Offer' },
  { key: 'closed', label: 'Closed' },
];
export const stageLabel = (key) => STAGES.find((s) => s.key === key)?.label ?? key;

/** Where a job stands, as the map has it: a job you haven't applied to is Ready once it has a kit. */
export function stageOf(job) {
  const status = job.applicationStatus ?? job.status ?? 'new';
  if (status === 'new' || status === 'interested') return job.kit || job.hasKit ? 'ready' : 'found';
  return ['rejected_by_employer', 'no_answer', 'skipped'].includes(status) ? 'closed' : status;
}

// --- dates ---------------------------------------------------------------------------------------

export function formatDay(d) {
  return new Date(d).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
}

/** "Thursday 17 December". */
export const longDay = (d) => new Date(d).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }).replace(',', '');

/** A run's date ('2026-12-10') as '10 Dec'. Noon, so no time zone moves it a day. */
export const runDay = (d) => new Date(`${d}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });

export const when = (d) => new Date(d).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
export const shortWhen = (d) => new Date(d).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

/** YYYY-MM-DD in local time, for <input type="date">. */
export function toDateInput(d) {
  if (!d) return '';
  const x = new Date(d);
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
}

export function addDays(days, from = new Date()) {
  const d = new Date(from);
  d.setDate(d.getDate() + days);
  return toDateInput(d);
}

/** Whole days from now until a date: 0 is today, -1 yesterday. */
export function daysUntil(at, now = new Date()) {
  const [a, b] = [new Date(now), new Date(at)].map((d) => new Date(d.getFullYear(), d.getMonth(), d.getDate()));
  return Math.round((b - a) / 86_400_000); // rounded, because a day can have 23 or 25 hours
}

/** How a follow-up date reads on a job's page. Empty without one. */
export function followUpText(followUpAt, now = new Date()) {
  if (!followUpAt) return '';
  const days = daysUntil(followUpAt, now);
  if (days < -1) return `Follow-up ${-days} days late`;
  if (days === -1) return 'Follow-up was due yesterday';
  if (days === 0) return 'Follow up today';
  return days === 1 ? 'Follow up tomorrow' : `Follow up ${formatDay(followUpAt)}`;
}

/** "posted yesterday", or "found 3 days ago" when the posting doesn't say when it was put up. */
export function postedWhen(job, now = new Date()) {
  const at = job.postedAt || job.firstSeenAt;
  if (!at) return '';
  const days = Math.max(0, -daysUntil(at, now));
  const ago = days < 2 ? ['today', 'yesterday'][days] : days < 14 ? `${days} days ago` : `${Math.floor(days / 7)} weeks ago`;
  return `${job.postedAt ? 'posted' : 'found'} ${ago}`;
}

/** How many minutes a time zone is ahead of UTC. */
function minutesAhead(timeZone, at) {
  const name = new Intl.DateTimeFormat('en', { timeZone, timeZoneName: 'longOffset' }).formatToParts(at).find((p) => p.type === 'timeZoneName').value;
  const [, sign, hours, minutes] = /([+-])(\d\d):(\d\d)/.exec(name) ?? [null, '+', 0, 0];
  return (sign === '-' ? -1 : 1) * (Number(hours) * 60 + Number(minutes));
}

/** What time it is where they are, and how far that is from here: "Friday 08:06, 4 hours behind you". */
export function theirTime(timeZone, now = new Date(), here = Intl.DateTimeFormat().resolvedOptions().timeZone) {
  const say = (options) => now.toLocaleString('en-GB', { timeZone, ...options });
  const apart = (minutesAhead(timeZone, now) - minutesAhead(here, now)) / 60;
  const [whole, rest] = [Math.trunc(Math.abs(apart)), { 0.25: '¼', 0.5: '½', 0.75: '¾' }[Math.abs(apart) % 1] ?? ''];
  const far = !apart ? 'the same as yours' : `${whole || ''}${rest} ${Math.abs(apart) <= 1 ? 'hour' : 'hours'} ${apart < 0 ? 'behind' : 'ahead of'} you`;
  return `${say({ weekday: 'long' })} ${say({ hour: '2-digit', minute: '2-digit' })}, ${far}`;
}

export function ago(ts, now = Date.now()) {
  if (!ts) return 'never';
  const mins = Math.round((now - new Date(ts).getTime()) / 60000);
  if (mins < 60) return `${Math.max(1, mins)}m ago`;
  if (mins < 48 * 60) return `${Math.round(mins / 60)}h ago`;
  return `${Math.round(mins / 1440)}d ago`;
}

// --- jobs ----------------------------------------------------------------------------------------

/** What a job pays a year, in the currency of its posting: "€75k to €90k", "¥11.5m". */
export function payText(pay) {
  if (!pay) return '';
  const say = (n) => new Intl.NumberFormat('en', { style: 'currency', currency: pay.currency, notation: 'compact', maximumFractionDigits: 1, trailingZeroDisplay: 'stripIfInteger' })
    .format(n).replace(/[KM]$/, (unit) => unit.toLowerCase());
  return pay.max > pay.min ? `${say(pay.min)} to ${say(pay.max)}` : say(pay.min);
}

export const capitalize = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);

const MODES = { remote: 'remote', hybrid: 'hybrid', onsite: 'on site' };

/** Where the job is, and how you'd work there unless the location already says so. */
export function placeText(job) {
  const place = (job.location || '').trim();
  const mode = MODES[job.workMode];
  if (!place) return mode ? capitalize(mode) : '';
  if (!mode || new RegExp(mode.replace(' ', '[- ]?'), 'i').test(place)) return place;
  return `${place}, ${mode}`;
}

/** The same in few words, for a block on the map: "Amsterdam, hybrid", "Remote, worldwide". */
export function shortPlace(job) {
  const place = (job.location || '').trim();
  const mode = MODES[job.workMode];
  if (!place) return mode ? capitalize(mode) : '';
  const open = /^(worldwide|anywhere)/i.test(place) ? 'worldwide' : /^(?:fully )?remote\b[\s(,:–-]*(.*?)\)?$/i.exec(place)?.[1];
  if (open != null) return ['Remote', /^(worldwide|anywhere)/i.test(open) ? 'worldwide' : open].filter(Boolean).join(', ');
  const places = place.split(/\s*(?:;|\||\/|\s(?:or|and)\s)\s*/i);
  const city = places[0].replace(/\(.*\)/, '').split(',')[0].trim() || place;
  const said = mode && new RegExp(mode.replace(' ', '[- ]?'), 'i').test(city);
  return [places.length > 1 ? `${city} and more` : city, !said && mode].filter(Boolean).join(', ');
}

/**
 * Where a title may wrap in a headline: not inside "Full-Stack" (word joiners around the hyphen),
 * but after the slash of "JavaScript/TypeScript" (a zero-width space). Nothing draws either.
 */
export const unbroken = (text) => String(text ?? '').replace(/(\w)-(?=\w)/g, '$1\u2060-\u2060').replace(/\/(?=\w)/g, '/\u200b');

export const companyName = (job) => job.company || 'Unknown company';

/** The posting itself offers to sponsor a visa, says the full score, or before that a search for the words. */
const outlookOf = (job) => job.analysis?.visaOutlook ?? job.visaOutlook;
const offersVisa = (job) => (outlookOf(job) ? outlookOf(job) === 'offered' : job.visaSignal === 'sponsors_visa');
/**
 * An official list says less than the posting, but knows better than the AI's guess. Only that an employer
 * has no permits so far settles nothing.
 */
const listSettles = (job) => !offersVisa(job) && !!job.sponsors?.some((s) => s.found !== 'none' || s.licence);

/** What an official list, the scoring, or failing those the posting, says about a visa. Empty when it isn't clear. */
export function visaText(job) {
  if (listSettles(job)) return job.sponsors[0].short;
  const outlook = outlookOf(job);
  if (outlook && outlook !== 'unclear') return label('visaOutlook', outlook);
  return { sponsors_visa: 'Sponsors visas', no_sponsorship: 'No sponsorship' }[job.visaSignal] ?? '';
}

/** A visa is no problem here: none is needed, they offer one, or an official list has the employer. */
export const visaIsFine = (job) => (listSettles(job) ? job.sponsors[0].found !== 'none' : offersVisa(job) || outlookOf(job) === 'not_needed');

/** What to look out for in its postings while you could still apply: "No longer open", "Open for 7 months". Mostly nothing. */
export const postingText = (job) => (['found', 'ready'].includes(stageOf(job)) ? job.posting?.short ?? '' : '');
/** It waits for you, but the job is gone. */
export const isGone = (job) => !!postingText(job) && job.posting.state === 'gone';

const SOURCES = {
  greenhouse: 'Greenhouse', lever: 'Lever', ashby: 'Ashby', adzuna: 'Adzuna', jooble: 'Jooble', ycombinator: 'Y Combinator',
  remotive: 'Remotive', remoteok: 'Remote OK', weworkremotely: 'We Work Remotely', arbeitnow: 'Arbeitnow', himalayas: 'Himalayas', hackernews: 'Hacker News',
  linkedin_alerts: 'LinkedIn alerts', linkedin: 'LinkedIn search', indeed_alerts: 'Indeed alerts',
};
/** What a job source is called. */
export const sourceName = (key) => SOURCES[key] ?? key;
const SITES = { linkedin: 'LinkedIn', linkedin_alerts: 'LinkedIn', indeed_alerts: 'Indeed' };
/** The site a posting is on, whichever way Navlen found it. */
export const siteName = (key) => SITES[key] ?? sourceName(key);

const sentence = (text) => (/[.!?]$/.test(text) ? text : `${text}.`);

/**
 * What decides whether the job could work for you: [{ name, lines: [{ text, list, page }] }]. `list` is the
 * page of the official sponsor list a line comes from, `page` a posting it is about, and `saysSo` tells
 * whether your letter mentions a skill.
 */
export function jobFacts(job, { saysSo = () => false } = {}) {
  const a = job.analysis;
  const facts = [];
  const add = (name, lines) => { if (lines.length) facts.push({ name, lines }); };

  const visa = (job.sponsors ?? []).map((s) => ({ text: sentence(s.text.replace(': ', '. ')), list: s.page }));
  if (!listSettles(job)) {
    const known = visaText(job);
    if (known) visa.unshift({ text: sentence(known) });
    else if (outlookOf(job) && !visa.length) visa.push({ text: "The posting doesn't say." });
  }
  add('Visa', visa);
  const linked = (lines) => (lines ?? []).map((l) => ({ text: sentence(l.text), page: l.url }));
  add('Posting', linked(job.posting?.lines));
  // A list that the visa line names already isn't named again.
  const company = job.employer?.company ?? [];
  const others = company.filter((l) => !visa.some((v) => v.list && v.list === l.url));
  add('Company', linked(others));
  add('Remote', linked(job.employer?.remote));

  if (a?.matchedSkills?.length) add('You have', [{ text: a.matchedSkills.join(', ') }]);
  const lacks = a?.missingSkills ?? [];
  const extras = a?.niceToHave?.length ? ` Nice to have: ${a.niceToHave.join(', ')}.` : '';
  const told = lacks.filter(saysSo);
  if (lacks.length) {
    const inLetter = told.length ? ` The letter ${told.length === lacks.length ? 'says so' : `mentions ${told.join(' and ')}`}.` : '';
    add('You lack', [{ text: inLetter || extras ? `${lacks.join(', ')}.${inLetter}${extras}` : lacks.join(', ') }]);
  } else if (extras || a?.matchedSkills?.length) add('You lack', [{ text: extras ? `Nothing they require.${extras}` : 'Nothing they ask for.' }]);

  add('Look out', [
    a?.locationFit === 'region_locked' && label('locationFit', 'region_locked'),
    ['too_junior', 'too_senior'].includes(a?.seniorityFit) && label('seniorityFit', a.seniorityFit),
    ...(a?.redFlags ?? []),
    !job.needsText && (job.description?.length ?? 0) < 200 && 'The posting says very little',
  ].filter(Boolean).map((text) => ({ text: sentence(text) })));
  return facts;
}

// --- documents ---------------------------------------------------------------------------------------

export const paragraphs = (text) => String(text ?? '').split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);

/** A posting's plain text as blocks: { type: 'head' | 'text', text } and { type: 'list', items }. */
export function postingBlocks(text) {
  const blocks = [];
  const lines = String(text ?? '').split('\n').map((l) => l.trim());
  lines.forEach((line, i) => {
    if (!line) return;
    const bullet = /^[-•*·]\s+(.+)$/.exec(line);
    if (bullet) {
      if (blocks.at(-1)?.type === 'list') blocks.at(-1).items.push(bullet[1]);
      else blocks.push({ type: 'list', items: [bullet[1]] });
      return;
    }
    // A short line on its own, without a sentence's ending, is a heading when something follows it.
    const alone = !lines[i - 1];
    const follows = lines.slice(i + 1).some(Boolean);
    const isHead = alone && follows && line.length <= 60 && line.split(/\s+/).length <= 8 && !/[.!?,;]$/.test(line);
    blocks.push({ type: isHead ? 'head' : 'text', text: isHead ? line.replace(/:$/, '') : line });
  });
  return blocks;
}

/** Why you skip a job: what Navlen keeps, and how the dashboard says it (src/skips.js has what the AI makes of it). */
export const SKIP_REASONS = [
  ['skills', 'Missing skills'], ['place', 'Place or visa'], ['pay', 'Pay'], ['work', 'Not my kind of work'], ['closed', "It's closed"],
];

const STATUS_EVENTS = {
  new: 'Put back on the list', interested: 'Marked interested', applied: 'You applied', interviewing: 'Moved to Interviewing',
  offer: 'Moved to Offer', rejected_by_employer: 'Moved to Closed', no_answer: 'Closed without an answer', skipped: 'Skipped',
};

/** Navlen skipped the job by itself, because it closed (src/tracker.js). */
export const isAutoSkip = ({ type, notes }) => type === 'status:skipped' && notes === 'They took the posting down';

/** A timeline or activity event in words. */
export function eventText(type, notes = '') {
  const status = /^status:(.+)$/.exec(type || '')?.[1];
  if (isAutoSkip({ type, notes })) return 'Skipped by Navlen';
  if (status) {
    if (/auto-set from inbox sync/.test(notes || '')) return `Moved to ${stageLabel(stageOf({ status }))} after their email`;
    return STATUS_EVENTS[status] ?? `Marked ${status.replace(/_/g, ' ')}`;
  }
  const known = {
    'kit:auto': 'Application written',
    application_ack: 'An email says they got your application',
    rejection: 'An email says no',
    interview_invite: 'An email invites you to interview',
    offer: 'An email brings an offer',
  };
  return known[type] || String(type || '').replace(/_/g, ' ');
}

/** What an event's notes add to its text: an email's subject, the score. The server's own markers add nothing. */
export function eventNote(notes) {
  if (!notes || notes === 'auto-set from inbox sync' || notes === 'bulk action') return '';
  const score = /^Kit built automatically \(score (\d+)\)$/.exec(notes)?.[1];
  return score ? `It scored ${score}` : notes;
}

/**
 * A javascript: link that loads the API's bookmarklet on an application page. `key` is the
 * job's bookmarkletKey: the API refuses other sites, except this job's bookmarklet with its key.
 * __NAVLEN_API__ (the API's address) comes from vite.config.js.
 */
export function buildBookmarklet(jobId, key) {
  const api = __NAVLEN_API__;
  const js = `(function(){window.__NAVLEN_API__=${JSON.stringify(api)};window.__NAVLEN_JOB_ID__=${JSON.stringify(jobId)};window.__NAVLEN_KEY__=${JSON.stringify(key)};var s=document.createElement('script');s.src=${JSON.stringify(api)}+'/bookmarklet.js?t='+Date.now();document.body.appendChild(s);})();`;
  return `javascript:${encodeURIComponent(js)}`;
}

// --- kit editing ---------------------------------------------------------------------------------

/** "projectManagement" → "Project management". The same as in the resume's PDF (src/pdf.js). */
const SPELLED = { devops: 'DevOps', soft: 'Soft skills' };
export const categoryLabel = (key) => {
  if (/^\p{Lu}|[ &/]/u.test(key)) return key; // a name you gave it yourself
  const words = String(key).replace(/(\p{Ll})(\p{Lu})/gu, '$1 $2').toLowerCase();
  return SPELLED[words] ?? words.charAt(0).toUpperCase() + words.slice(1);
};
export const splitList = (text) => String(text ?? '').split(/[,\n]/).map((s) => s.trim()).filter(Boolean);
export const splitLines = (text) => String(text ?? '').split('\n').map((s) => s.replace(/^\s*[-•*]\s*/, '').trim()).filter(Boolean);
