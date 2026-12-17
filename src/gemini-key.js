// The Gemini key you paste in the dashboard: tried at Google first, then kept in .env.
import { saveEnv } from './env-file.js';

export class KeyError extends Error {}

/** Listing one model costs none of the day's calls. */
const TRY = 'https://generativelanguage.googleapis.com/v1beta/models?pageSize=1';

export async function saveGeminiKey(raw, { ask = fetch, save = saveEnv } = {}) {
  if (process.env.NAVLEN_DEMO) throw new KeyError('The demo works without a key.');
  const key = String(raw ?? '').trim();
  if (!/^[\w.-]{20,200}$/.test(key)) throw new KeyError("That doesn't look like a Gemini key. It's one long word without spaces.");
  let res;
  try { res = await ask(TRY, { headers: { 'x-goog-api-key': key }, signal: AbortSignal.timeout(15_000) }); } catch {
    throw new KeyError("Google doesn't answer, so the key couldn't be tried. Check your connection and save it again.");
  }
  if ([400, 401, 403].includes(res.status)) throw new KeyError("Google doesn't accept this key. Copy it again, all of it.");
  if (!res.ok && res.status !== 429) throw new KeyError(`Google answers with an error (${res.status}), so the key couldn't be tried. Save it again in a minute.`);
  await save({ GEMINI_API_KEY_FREE_TIER: key });
}
