// The Gemini plan: which key, which models, and how much of today's free quota is left.
//
// With a free-tier key (GEMINI_API_KEY_FREE_TIER) every call uses that key. Nothing falls back to a
// paid one: when the free quota is used up the work waits until it fills up again, and no bill
// starts. Google counts free calls per model, from midnight to midnight Pacific time. So each of
// Navlen's jobs has models of its own, and a backup steps in when they are used up or busy.
import { FREE_LIMITS, FREE_LIMITS_DEFAULT, GEMINI_EMBEDDING_MODEL } from './config.js';

const freeKey = () => process.env.GEMINI_API_KEY_FREE_TIER?.trim();
const paidKey = () => process.env.GEMINI_API_KEY?.trim();

/** Nothing can be scored or written before there is a key. The demo calls nothing. */
export const needsKey = () => !process.env.NAVLEN_DEMO && !freeKey() && !paidKey();

/** Whether calls go through a free-tier key. Without any key yet it's the free plan, and so it is in the demo. */
export const isFree = () => !!process.env.NAVLEN_DEMO || !!freeKey() || !paidKey();

/** The key for this plan. */
export function apiKey() {
  const key = freeKey() || paidKey();
  if (!key) throw new Error("There's no Gemini key yet. Get a free one at https://aistudio.google.com/apikey and paste it in the dashboard, or put it in .env as GEMINI_API_KEY_FREE_TIER.");
  return key;
}

/** Navlen's jobs for the AI, and the setting that names the model for each on a paid key. */
const PAID_SETTING = { full: 'models.flash', second: 'models.pro', write: 'models.flash', letter: 'models.flash', quick: 'quick.model' };

/**
 * The models for one job ('full', 'second', 'write', 'letter', 'quick' or 'embed'): its own, in the
 * order to try them, and the backup for when those are used up or too busy.
 */
export function modelsFor(job, settings) {
  // Every stored vector comes from this model, so nothing can stand in for it.
  if (job === 'embed') return { own: [GEMINI_EMBEDDING_MODEL], backup: [] };
  if (!isFree()) return { own: [settings[PAID_SETTING[job]]], backup: [] };
  // An application that needs a new letter ('letter') goes to the second look's model first: it keeps to
  // the resume, where the smaller one makes the posting's wishes into claims about you.
  const own = job === 'letter' ? [...new Set([...settings['free.second'], ...settings['free.write']])] : settings[`free.${job}`];
  return { own, backup: settings['free.backup'].filter((m) => !own.includes(m)) };
}

/** A model's free limits: requests a minute, input tokens a minute, requests a day. */
export function limitsOf(model, settings = {}) {
  return { ...(FREE_LIMITS[model] ?? FREE_LIMITS_DEFAULT), ...settings['free.limits']?.[model] };
}

// --- the free day ----------------------------------------------------------------------------------

const pacific = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', hourCycle: 'h23', hour: 'numeric', minute: 'numeric', second: 'numeric' });

/** How long ago the Pacific day started, by its clock. */
function sincePacificMidnight(at) {
  const part = Object.fromEntries(pacific.formatToParts(at).map((p) => [p.type, Number(p.value)]));
  return ((part.hour * 60 + part.minute) * 60 + part.second) * 1000 + (at.getTime() % 1000);
}

/** The midnight nearest to `guess`: an hour off when the clocks changed in between. */
function midnightNear(guess) {
  const since = sincePacificMidnight(new Date(guess));
  return new Date(since < 12 * 3600e3 ? guess - since : guess + (24 * 3600e3 - since));
}

/** When the current free day started. */
export const quotaStart = (now = new Date()) => midnightNear(now.getTime() - sincePacificMidnight(now));
/** When the free quota fills up again. */
export const quotaReset = (now = new Date()) => midnightNear(now.getTime() - sincePacificMidnight(now) + 24 * 3600e3);

/** A time of day on this computer's clock, like 13:00. */
export const clockTime = (at) => at.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });

/**
 * How much of the free day is used, job by job: { resetsAt, jobs: [{ key, used, limit, models }] }.
 * `calls` counts the calls per model since the day started, Infinity when Google says it's used up.
 * The last one, 'backup', is there for when a job's own models are used up or too busy.
 */
export function quotaOf(calls, settings, now = new Date()) {
  return {
    resetsAt: quotaReset(now).toISOString(),
    jobs: ['full', 'second', 'write', 'quick', 'embed', 'backup'].map((key) => {
      const ids = key === 'backup' ? settings['free.backup'] : modelsFor(key, settings).own;
      const models = ids.map((model) => ({ model, used: calls[model] ?? 0, limit: limitsOf(model, settings).rpd }));
      return {
        key,
        used: models.reduce((n, m) => n + Math.min(m.used, m.limit), 0),
        limit: models.reduce((n, m) => n + m.limit, 0),
        models: models.map((m) => m.model),
      };
    }),
  };
}
