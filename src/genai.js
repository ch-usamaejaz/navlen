// The Gemini client (Google's @google/genai SDK), shared by scoring and embeddings. On the free plan
// (plan.js) calls wait their turn inside Google's limits, and go out without your name (mask.js).
import { GoogleGenAI } from '@google/genai';
import { resumeMask } from './mask.js';
import { createPace, realClock } from './pace.js';
import { apiKey, clockTime, isFree, limitsOf, quotaReset } from './plan.js';

let client = null;

export function genai() {
  if (client) return client;
  // npm run demo shows made-up data and never calls Gemini.
  if (process.env.NAVLEN_DEMO) throw new Error('Gemini is off in the demo, which shows made-up data');
  // v1beta, as the old SDK used: the preview models (gemini-3-flash-preview,
  // gemini-3.1-pro-preview) aren't served on v1, the new SDK's default.
  client = new GoogleGenAI({ apiKey: apiKey(), apiVersion: 'v1beta', httpOptions: { timeout: 180_000 } });
  return client;
}

/** Tests swap in a fake client, and a clock that doesn't wait; pass null to go back to the real ones. */
export function setClientForTests(fake, testClock = null) {
  client = fake;
  clock = testClock ?? realClock;
  inTurn = createPace(clock);
  usedUp.clear();
  resting.clear();
  patience = YOURS;
}

// --- Google's free limits ---------------------------------------------------------------------------

/** Today's free calls are used up: for one model, or for every model that could do a job. */
export class QuotaError extends Error {
  /** `news`: Google said so just now; otherwise it had already said so before. */
  constructor(now = new Date(), { news = false } = {}) {
    super(`Google's free quota for today is used up. It fills up again at ${clockTime(quotaReset(now))}.`);
    this.name = 'QuotaError';
    this.news = news;
  }
}

let clock = realClock;
let inTurn = createPace(clock);
const usedUp = new Map(); // model → when its next free day starts

/** What a refusal was about: { day: true }, { waitMs } until the minute is over, or null for another error. */
export function readLimit(error) {
  if (error?.status !== 429) return null;
  let details = [];
  try { details = JSON.parse(error.message).error?.details ?? []; } catch { /* not the usual answer: wait a little */ }
  const of = (type) => details.find((d) => String(d['@type']).endsWith(type));
  if (of('QuotaFailure')?.violations?.some((v) => /PerDay/i.test(v.quotaId))) return { day: true };
  const seconds = Number.parseFloat(of('RetryInfo')?.retryDelay);
  return { waitMs: Math.min(Number.isFinite(seconds) ? seconds * 1000 + 500 : 15_000, 65_000) };
}

/** Send one call, within the model's limits on the free plan. */
async function call(model, text, limits, send) {
  if (!isFree()) return send();
  const tokens = Math.ceil(text.length / 3.5); // a careful guess: Google counts them after the fact
  for (let attempt = 1; ; attempt++) {
    if (usedUp.get(model) > clock.now()) throw new QuotaError(new Date(clock.now()));
    await inTurn(model, tokens, limits ?? limitsOf(model));
    try {
      return await send();
    } catch (e) {
      const limit = readLimit(e);
      if (!limit || attempt >= 4) throw e;
      if (limit.day) {
        usedUp.set(model, quotaReset(new Date(clock.now())).getTime());
        throw new QuotaError(new Date(clock.now()), { news: true });
      }
      await clock.sleep(limit.waitMs);
    }
  }
}

// --- busy models -------------------------------------------------------------------------------------

// Google turns calls away when a model is too busy, and such a call still counts as one of the day's
// free calls. So a model that was too busy rests, twice as long each time, while the next one works.
const resting = new Map(); // model → { until, pause }

// How long to wait for busy models: for a job's own ones, and for the last ones that can help. When
// you click something, the backup answers at once. A run has time, and waits for the better models.
const YOURS = { own: 0, last: 45_000 };
const A_RUNS = { own: 120_000, last: 120_000 };
let patience = YOURS;

/** For a run, where nobody is waiting. */
export const bePatient = () => { patience = A_RUNS; };

const unreachable = (e) => !e.status && /fetch failed|network|socket|timed? ?out|abort/i.test(`${e.name} ${e.message}`);
const tooBusy = (e) => e.status === 408 || e.status === 429 || e.status >= 500;

/** What went wrong with a call, in a sentence. Google's errors carry it inside JSON. */
export function sayError(e) {
  if (tooBusy(e)) return "Google's AI is too busy right now. Try again in a few minutes.";
  if (unreachable(e)) return "Google's AI can't be reached. Check the internet connection.";
  let said;
  try { said = JSON.parse(e.message).error.message; } catch { said = e?.message || String(e); }
  return e?.status && /API key/i.test(said) ? `Google doesn't accept the Gemini key in .env: ${said}` : said;
}

/**
 * The first answer these models give: a job's own models in their order, then the backup.
 * `attempt(model)` makes one call and reads the answer. Throws a QuotaError when today's free calls
 * are used up for all of them.
 */
export async function firstAnswer({ own, backup = [] }, attempt) {
  const out = new Set(); // models that can't help with this one
  const unreadable = new Set();
  let failure = null;
  let quota = null;
  for (const models of backup.length ? [own, backup] : [own]) {
    const isLast = models === backup || !backup.length;
    const giveUp = clock.now() + (isLast ? patience.last : patience.own);
    for (;;) {
      const left = models.filter((m) => !out.has(m));
      if (!left.length) break;
      const now = clock.now();
      let model = left.find((m) => !(resting.get(m)?.until > now));
      if (!model) {
        const soonest = Math.min(...left.map((m) => resting.get(m).until));
        if (soonest <= giveUp) {
          await clock.sleep(Math.min(soonest - now, 5_000));
          continue;
        }
        if (failure || quota || !isLast) break;
        model = left[0]; // nobody could be asked at all: one try is worth it
      }
      // After a rest one call finds out whether the model has time again, while others wait.
      const rested = resting.get(model);
      if (rested) rested.until = now + 60_000;
      try {
        const answer = await attempt(model);
        resting.delete(model);
        return answer;
      } catch (e) {
        if (e instanceof QuotaError) {
          quota = e;
          out.add(model);
          continue;
        }
        failure = e;
        if (tooBusy(e) || unreachable(e)) {
          const first = isFree() ? 15_000 : 2_000;
          const pause = rested ? Math.min(rested.pause * 2, 240_000) : first;
          if (rested || !resting.has(model)) resting.set(model, { pause, until: clock.now() + pause });
        } else if (e.status || unreadable.has(model)) {
          out.add(model); // it doesn't exist, it won't take this, or its answer is no use twice in a row
        } else {
          unreadable.add(model);
        }
      }
    }
  }
  throw failure ?? quota;
}

/**
 * One request in JSON mode. Resolves to { text, usageMetadata }: the JSON, and the token counts
 * that the usage log needs.
 */
export async function generateJson(model, prompt, { schema = null, thinkingLevel = null, limits = null } = {}) {
  const config = { responseMimeType: 'application/json' };
  if (schema) config.responseSchema = schema;
  if (thinkingLevel) config.thinkingConfig = { thinkingLevel };
  const gemini = genai();
  const mask = isFree() ? await resumeMask() : null;
  const contents = mask ? mask.hidePrompt(prompt) : prompt;
  const { text, usageMetadata } = await call(model, contents, limits, () => gemini.models.generateContent({ model, contents, config }));
  return { text: mask ? mask.reveal(text) : text, usageMetadata };
}

/** The embedding vector for one text. */
export async function embedOne(model, text, { limits = null } = {}) {
  const gemini = genai();
  const contents = isFree() ? (await resumeMask()).hide(text) : text;
  const res = await call(model, contents, limits, () => gemini.models.embedContent({ model, contents }));
  const values = res?.embeddings?.[0]?.values;
  if (!Array.isArray(values) || !values.length) throw new Error('empty embedding in the response');
  return values;
}
