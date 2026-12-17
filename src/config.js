// Fixed tuning that rarely changes. Everything you might adjust day to day (budgets,
// thresholds, models, schedule, searches, filter rules) lives in the database and is
// edited from the dashboard's Settings: see src/settings.js and src/config-store.js.

export const EMBED_BATCH_SIZE = 20;
export const QUICK_CONCURRENCY = 4;
export const FLASH_CONCURRENCY = 5;
export const PRO_CONCURRENCY = 3;

// gemini-embedding-001: #1 on MTEB English (68.32) when chosen, GA and stable. Changing it
// invalidates every stored job embedding, so it stays in code.
export const GEMINI_EMBEDDING_MODEL = 'gemini-embedding-001';

// USD per million tokens. Thinking tokens are billed as output. Models missing here can
// be priced from Settings (models.pricing).
export const PRICING_USD_PER_M_TOKENS = {
  'gemini-2.5-flash-lite':       { input: 0.10, output: 0.40 },
  'gemini-2.5-flash':            { input: 0.30, output: 2.50 },
  'gemini-2.5-pro':              { input: 1.25, output: 10.00 },
  'gemini-3-flash-preview':      { input: 0.50, output: 3.00 },
  'gemini-3-pro-preview':        { input: 2.00, output: 12.00 },
  'gemini-3.1-flash-lite':       { input: 0.25, output: 1.50 },
  'gemini-3.1-pro-preview':      { input: 2.00, output: 12.00 },
  'gemini-3.5-flash-lite':       { input: 0.30, output: 2.50 },
  'gemini-embedding-001':        { input: 0.15, output: 0 },
  'gemini-embedding-2':          { input: 0.15, output: 0 },
  'gemini-embedding-2-preview':  { input: 0.15, output: 0 },
};

// Google's free tier, per model: requests a minute, input tokens a minute and requests a day, as
// AI Studio showed them on 10 December 2026. Google changes them now and then; Settings corrects
// them without a code change, and a model that turns out to be used up makes way for the next anyway.
export const FREE_LIMITS = {
  'gemini-4-hydrogen':           { rpm: 5, tpm: 250_000, rpd: 20 },
  'gemini-3.8-flash':            { rpm: 5, tpm: 250_000, rpd: 20 },
  'gemini-3.6-flash':            { rpm: 5, tpm: 250_000, rpd: 20 },
  'gemini-3-flash-preview':      { rpm: 5, tpm: 250_000, rpd: 20 },
  'gemini-3.5-flash-lite':       { rpm: 15, tpm: 250_000, rpd: 500 },
  'gemini-3.1-flash-lite':       { rpm: 15, tpm: 250_000, rpd: 500 },
  'gemini-2.5-flash-lite':       { rpm: 10, tpm: 250_000, rpd: 20 },
  'gemini-embedding-001':        { rpm: 100, tpm: 30_000, rpd: 1000 },
  'gemini-embedding-2':          { rpm: 100, tpm: 30_000, rpd: 1000 },
};
export const FREE_LIMITS_DEFAULT = { rpm: 5, tpm: 250_000, rpd: 20 };

export const HTTP_TIMEOUT_MS = 30_000;
// Max requests in flight across all sources at once.
export const HTTP_MAX_CONCURRENT = 6;
export const HTTP_USER_AGENT = 'navlen/0.1 (personal job search assistant)';
