import { readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { EMBED_BATCH_SIZE, GEMINI_EMBEDDING_MODEL, PRICING_USD_PER_M_TOKENS } from './config.js';
import { logApiUsage, logRefusal } from './db.js';
import { QuotaError, embedOne, firstAnswer, sayError } from './genai.js';
import { isFree, limitsOf, modelsFor } from './plan.js';
import { loadResume } from './profiles.js';
import { loadSettings } from './settings.js';

let resumeEmbedding;

const RESUME_EMBED_CACHE = new URL('../data/resume-embedding.json', import.meta.url);

export async function embedText(text) {
  const truncated = text.slice(0, 8000);
  const settings = await loadSettings().catch(() => ({}));
  const values = await firstAnswer(modelsFor('embed', settings), (model) =>
    embedOne(model, truncated, { limits: limitsOf(model, settings) }).catch(async (e) => {
      await logRefusal(model, 'embedding', e);
      throw e;
    })).catch((e) => { throw e instanceof QuotaError ? e : new Error(sayError(e)); });
  const approxTokens = Math.ceil(truncated.length / 4);
  const pricing = PRICING_USD_PER_M_TOKENS[GEMINI_EMBEDDING_MODEL] || { input: 0 };
  await logApiUsage({
    model: GEMINI_EMBEDDING_MODEL,
    operation: 'embedding',
    promptTokens: approxTokens,
    responseTokens: 0,
    costUsd: isFree() ? 0 : (approxTokens / 1_000_000) * pricing.input,
    free: isFree(),
  }).catch(() => {});
  return values;
}

export async function embedBatch(texts) {
  const out = [];
  for (let i = 0; i < texts.length; i += EMBED_BATCH_SIZE) {
    const slice = texts.slice(i, i + EMBED_BATCH_SIZE);
    const results = await Promise.allSettled(slice.map((t) => embedText(t)));
    for (const r of results) out.push(r.status === 'fulfilled' ? r.value : null);
  }
  return out;
}

export async function getResumeEmbedding() {
  if (resumeEmbedding) return resumeEmbedding;
  const text = buildResumeText(await loadResume());
  // The cache is only valid for the same resume text and the same model; otherwise every
  // job similarity is computed against a stale (or differently sized) vector.
  const textHash = createHash('sha256').update(`${GEMINI_EMBEDDING_MODEL}\n${text}`).digest('hex');
  if (existsSync(RESUME_EMBED_CACHE)) {
    const cached = JSON.parse(await readFile(RESUME_EMBED_CACHE, 'utf8'));
    if (cached?.textHash === textHash && Array.isArray(cached.embedding) && cached.embedding.length > 100) {
      resumeEmbedding = cached.embedding;
      return resumeEmbedding;
    }
  }
  resumeEmbedding = await embedText(text);
  await ensureDataDir();
  await writeFile(RESUME_EMBED_CACHE, JSON.stringify({ model: GEMINI_EMBEDDING_MODEL, textHash, embedding: resumeEmbedding }, null, 2));
  return resumeEmbedding;
}

function buildResumeText(resume) {
  const skills = Object.values(resume.skills).flat().join(', ');
  const experience = resume.experience
    .map((e) => `${e.title} at ${e.company} (${e.from} - ${e.to}): ${e.highlights.join(' ')} Keywords: ${(e.keywords || []).join(', ')}`)
    .join('\n');
  return [
    `${resume.name}, ${resume.yearsOfExperience}+ year Software Engineer.`,
    `Summary: ${resume.summary}`,
    `Skills: ${skills}`,
    `Experience:\n${experience}`,
    `Roles of interest: ${(resume.preferences?.rolesOfInterest || []).join(', ')}`,
  ].join('\n\n');
}

export function buildJobEmbeddingText(job) {
  const tags = (job.tags || []).join(', ');
  const desc = (job.description || '').slice(0, 4000);
  return `${job.title}\nCompany: ${job.company || ''}\nLocation: ${job.location || ''}\nTags: ${tags}\n\n${desc}`;
}

export function cosineSimilarity(a, b) {
  if (!a || !b || a.length !== b.length) return 0;
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  if (na === 0 || nb === 0) return 0;
  return dot / (Math.sqrt(na) * Math.sqrt(nb));
}

async function ensureDataDir() {
  const dir = new URL('../data/', import.meta.url);
  const { mkdir } = await import('node:fs/promises');
  await mkdir(dir, { recursive: true });
}
