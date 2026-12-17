import { readFile } from 'node:fs/promises';
import { existsSync, statSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { redactDeep } from './confidential.js';

const cache = new Map(); // kind of job → { file, changed, resume }

const FRONTEND_RE = /\b(front[\s-]?end|vue|react|angular|nuxt|next\.?js|svelte|web\s+ui|client[\s-]?side)\b/i;
const BACKEND_RE = /\b(back[\s-]?end|node\.?js|nest\.?js|express|api\s+engineer|server[\s-]?side|microservice)\b/i;
const FULLSTACK_RE = /\b(full[\s-]?stack|fullstack)\b/i;

export function pickProfile(job) {
  const hay = `${job.title || ''} ${(job.tags || []).join(' ')}`;
  if (FULLSTACK_RE.test(hay)) return 'fullstack';
  if (FRONTEND_RE.test(hay) && !BACKEND_RE.test(hay)) return 'frontend';
  if (BACKEND_RE.test(hay) && !FRONTEND_RE.test(hay)) return 'backend';
  return 'default';
}

/** The resume for a kind of job ('frontend', 'backend', 'fullstack'), or the one for all of them. */
export async function loadResume(profile = 'default') {
  const candidates = [];
  // RESUME_FILE, when set, is the only resume: npm run demo points it at its made-up one, so
  // the demo's bookmarklet, PDFs and kit editor never show yours.
  if (process.env.RESUME_FILE) {
    candidates.push(pathToFileURL(resolve(process.env.RESUME_FILE)));
  } else {
    if (profile && profile !== 'default') {
      candidates.push(new URL(`../resume.${profile}.json`, import.meta.url));
    }
    candidates.push(new URL('../resume.json', import.meta.url));
  }
  const url = candidates.find((u) => existsSync(u));
  if (!url) throw new Error("There's no resume yet. Upload yours in the dashboard.");
  // Read again once the file has changed, so an edit counts without restarting the server.
  const changed = statSync(url).mtimeMs;
  const known = cache.get(profile);
  if (known?.file === url.href && known.changed === changed) return known.resume;
  let parsed;
  try { parsed = JSON.parse(await readFile(url, 'utf8')); } catch (e) {
    throw new Error(`${basename(fileURLToPath(url))} isn't valid JSON: ${e.message}`);
  }
  // Everything built from the resume can reach an employer, so NDA names are
  // replaced here, once, for every consumer (Gemini prompts, PDFs, the dashboard).
  const resume = redactDeep(parsed);
  cache.set(profile, { file: url.href, changed, resume });
  return resume;
}
