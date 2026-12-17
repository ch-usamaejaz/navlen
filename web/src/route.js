// Today's route: which jobs need you, what there is to do at each, and the dates that come after today.
// Pure functions, so they can be tested without a page. A card is a job as the map has it (src/cards.js).
import { companyName, daysUntil, isGone } from './format.js';

/** The districts with stops, in the order of the streets. */
export const STREETS = ['found', 'ready', 'applied', 'interviewing', 'offer'];

/** What you do at a stop, and about how many minutes it takes. */
export const MINUTES = { send: 3, follow: 1, prepare: 5, answer: 2 };
/** "Just the best" is this many applications. */
const BEST = 3;
/** The note of a reminder Navlen set by itself (AUTO_FOLLOW_UP_NOTE in src/tracker.js). It says nothing you'd want to read again. */
const AUTO_NOTE = 'No reply yet? Send a short follow-up.';

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const ownNote = (card) => (card.followUpNote && card.followUpNote !== AUTO_NOTE ? card.followUpNote : '');

// --- dates ---------------------------------------------------------------------------------------

/** A date without a time is the whole day, and is kept at midnight. */
export const hasTime = (at) => new Date(at).getHours() + new Date(at).getMinutes() > 0;
export const clock = (at) => new Date(at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
const isOver = (at, now) => (hasTime(at) ? new Date(at) < now : daysUntil(at, now) < 0);
/** Friday gets you ready for Monday. */
const nextWorkday = (now) => ({ 5: 3, 6: 2 })[now.getDay()] ?? 1;

/** "today", "tomorrow", "Monday" within a week, "16 December" further off. */
export function dayName(at, now) {
  const days = daysUntil(at, now);
  if (days >= -1 && days <= 1) return ['yesterday', 'today', 'tomorrow'][days + 1];
  const options = days > 1 && days < 7 ? { weekday: 'long' } : { day: 'numeric', month: 'long' };
  return new Date(at).toLocaleDateString('en-GB', options);
}
const capitalize = (s) => s.charAt(0).toUpperCase() + s.slice(1);
/** "on Monday", "today". */
const onDay = (at, now) => (Math.abs(daysUntil(at, now)) <= 1 ? dayName(at, now) : `on ${dayName(at, now)}`);

/** The thing itself out of a note: "Call with the platform team" is a call, "Take-home: …" a take-home. */
function thingIn(note) {
  const words = (note ?? '').split(/\s+(?:with|about|for|at|on|by)\s|[:,.(]/i)[0].trim();
  return words.length <= 22 ? words : '';
}

// --- what a block says --------------------------------------------------------------------------------

/** "Sent 3 days ago", or once its follow-up is due "No answer for 9 days". */
function sentText(card, now) {
  const days = card.statusUpdatedAt ? Math.max(0, -daysUntil(card.statusUpdatedAt, now)) : null;
  const isDue = card.followUpAt && daysUntil(card.followUpAt, now) <= 0;
  if (days == null) return isDue ? 'Time to follow up' : 'Sent';
  if (isDue && days > 0) return `No answer for ${plural(days, 'day')}`;
  return days < 2 ? `Sent ${['today', 'yesterday'][days]}` : `Sent ${days} days ago`;
}

/** "Call on Monday, 10:00", "Take-home by Wednesday". */
function meetingText(card, now) {
  const at = card.followUpAt;
  if (!at) return 'No date yet';
  const thing = thingIn(card.followUpNote);
  if (!hasTime(at)) return thing ? `${thing} by ${dayName(at, now)}` : capitalize(onDay(at, now));
  return `${thing ? `${thing} ${onDay(at, now)}` : capitalize(dayName(at, now))}, ${clock(at)}`;
}

function answerText(card, now) {
  if (!card.followUpAt) return card.followUpNote || 'They made you an offer'; // "You said yes"
  return `Answer ${daysUntil(card.followUpAt, now) < 0 ? 'was due' : 'by'} ${dayName(card.followUpAt, now)}`;
}

/** "Take-home by Wednesday" is too long for a block; "Take-home by Wed" isn't. */
const fit = (text) => (text.length > 21 ? text.replace(/\b(Mon|Tue|Wed|Thu|Fri|Sat|Sun)\w*day\b/, '$1') : text);

/** The one line that matters in a district, once you have sent the application. */
export function standingText(card, now = new Date()) {
  const say = { applied: sentText, interviewing: meetingText, offer: answerText }[card.column];
  if (say) return fit(say(card, now));
  if (card.column !== 'closed') return '';
  return card.status === 'no_answer' ? 'No answer' : 'They said no';
}

// --- the stops --------------------------------------------------------------------------------------------

/** What a job needs from you today: send, follow, prepare or answer. Null when nothing. */
export function taskOf(card, now = new Date()) {
  const days = card.followUpAt ? daysUntil(card.followUpAt, now) : null;
  if (card.column === 'ready') return isGone(card) ? null : 'send';
  if (card.column === 'applied') return days != null && days <= 0 ? 'follow' : null;
  if (card.column === 'offer') return (days == null ? !card.followUpNote : days <= 0) ? 'answer' : null;
  if (card.column !== 'interviewing') return null;
  if (days == null || isOver(card.followUpAt, now)) return 'answer';
  return days <= nextWorkday(now) ? 'prepare' : null;
}

function titleOf(kind, card) {
  const name = companyName(card);
  if (kind === 'answer' && card.column === 'interviewing' && card.followUpAt) return `How did ${name} go?`;
  return `${{ send: 'Apply to', follow: 'Follow up with', prepare: 'Prepare for', answer: 'Answer' }[kind]} ${name}`;
}

function noteOf(kind, card, now) {
  if (kind === 'send') return card.title;
  if (kind === 'follow') return ownNote(card) || sentText(card, now);
  if (kind === 'answer' && card.column === 'interviewing' && !card.followUpAt) return 'They want to talk';
  return standingText(card, now);
}

/** Everything today: [{ id, kind, street, title, note, minutes, card }], street by street. `off` has the ids you took off. */
export function stopsOf(cards, now = new Date(), off = new Set()) {
  const stops = [];
  for (const card of cards) {
    const kind = off.has(card.id) ? null : taskOf(card, now);
    if (kind) stops.push({ id: card.id, kind, street: STREETS.indexOf(card.column), title: titleOf(kind, card), note: noteOf(kind, card, now), minutes: MINUTES[kind], card });
  }
  return stops.sort((a, b) => a.street - b.street);
}

/** The best applications only, for a day without much time. */
export const bestOf = (stops) => stops.filter((s) => s.kind === 'send').sort((a, b) => b.card.score - a.card.score).slice(0, BEST);

export const minutesOf = (stops) => stops.reduce((sum, s) => sum + s.minutes, 0);
/** "18 min", "1 h 12 min". */
export const minutesText = (min) => (min < 60 ? `${min} min` : [`${Math.floor(min / 60)} h`, min % 60 && `${min % 60} min`].filter(Boolean).join(' '));
export const stopsText = (stops) => plural(stops.length, 'stop');
/** "09:24": when you're done if you start now. */
export const doneBy = (stops, now = new Date()) => clock(new Date(now.getTime() + minutesOf(stops) * 60_000));

/**
 * How the route passes the streets that have stops: down the first one, back up the one beside it, and
 * over the top to any other. [{ street, down }]
 */
export function legsOf(streets) {
  let below = null; // the street the route is at the lower end of
  return streets.map((street) => {
    const down = below !== street - 1;
    below = down ? street : null;
    return { street, down };
  });
}

/** The stops in the order you reach them. On a phone there is one street, and you go straight down it. */
export function inDrivingOrder(stops, straight = false) {
  const streets = [...new Set(stops.map((s) => s.street))].sort((a, b) => a - b);
  return legsOf(streets).flatMap(({ street, down }) => {
    const here = stops.filter((s) => s.street === street);
    return down || straight ? here : here.reverse();
  });
}

// --- after today ------------------------------------------------------------------------------------------

/** The next dates with people: interviews, take-homes, answers and the reminders you wrote. [{ id, day, text }] */
export function comingUp(cards, now = new Date(), most = 4) {
  return cards
    .filter((c) => c.followUpAt && !isOver(c.followUpAt, now)
      && (c.column === 'interviewing' || (daysUntil(c.followUpAt, now) > 0 && (c.column === 'offer' || (c.column === 'applied' && ownNote(c))))))
    .sort((a, b) => new Date(a.followUpAt) - new Date(b.followUpAt))
    .slice(0, most)
    .map((c) => ({ id: c.id, day: shortDay(c.followUpAt, now), text: dateText(c) }));
}

function shortDay(at, now) {
  const days = daysUntil(at, now);
  if (days === 0) return 'Today';
  return new Date(at).toLocaleDateString('en-GB', days < 7 ? { weekday: 'short' } : { day: 'numeric', month: 'short' });
}

function dateText(card) {
  const name = companyName(card);
  if (card.column === 'offer') return `Answer ${name}`;
  if (card.column === 'applied') return `${name}: ${ownNote(card)}`;
  const thing = thingIn(card.followUpNote);
  return hasTime(card.followUpAt) ? `${thing || 'Talk'} with ${name}, ${clock(card.followUpAt)}` : `${thing || 'Next step'} for ${name}`;
}
