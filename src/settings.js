// Runtime settings. Defaults live here; the settings table stores only the values changed
// from the dashboard, so a new setting works without a migration and "reset" is a DELETE.
import { getDb } from './db.js';
import { isFree } from './plan.js';

const ADZUNA_COUNTRIES = ['gb', 'us', 'de', 'nl', 'fr', 'it', 'es', 'ch', 'at', 'be', 'au', 'nz', 'ca', 'sg', 'pl', 'br', 'mx', 'za'];

// `plan` marks a setting that only counts on one Gemini plan (plan.js): the dashboard shows those of
// the plan in use.
export const SETTING_DEFS = {
  'run.fullScoreBudget': {
    group: 'Run', type: 'int', default: 30, min: 0, max: 200,
    label: 'Jobs fully scored per run',
    help: 'A full score comes with the reasons and a cover letter. The best quick-scored jobs go first.',
  },
  'run.proBudget': {
    group: 'Run', type: 'int', default: 10, min: 0, max: 50,
    label: 'Best matches that get a second look',
    help: 'A stronger model scores them again and writes their letter anew.',
  },
  'run.matchScore': {
    group: 'Run', type: 'int', default: 60, min: 0, max: 100,
    label: 'Score that counts as a match',
    help: 'From this score a job is listed under Found and in the digest, and the best get a second look.',
  },
  'run.maxPerCompany': {
    group: 'Run', type: 'int', default: 2, min: 1, max: 20,
    label: 'Max jobs per company',
    help: 'Applied before full scoring and in the dashboard.',
  },
  'run.maxJobAgeDays': {
    group: 'Run', type: 'int', default: 3, min: 1, max: 30,
    label: 'Consider jobs posted in the last N days',
  },
  'run.expireAfterDays': {
    group: 'Run', type: 'int', default: 30, min: 1, max: 365,
    label: 'Drop jobs you never acted on after N days',
  },
  'postings.oldDays': {
    group: 'Run', type: 'int', default: 120, min: 14, max: 365,
    label: 'Point out postings that are open for N days or more',
    help: 'A job that is open for months may not be a real one. Navlen says so, and never drops a job for it.',
  },
  'run.minDescriptionChars': {
    group: 'Run', type: 'int', default: 600, min: 0, max: 5000, // Adzuna cuts every text at 500
    label: 'Shortest description worth a full score',
    help: 'A shorter one, like a job from LinkedIn\'s alerts, waits until you open the job and paste the posting\'s text.',
  },
  'run.dailyBudgetUsd': {
    group: 'Run', plan: 'paid', type: 'number', default: 2, min: 0, max: 100,
    label: 'Daily Gemini budget (USD)',
    help: 'Scoring stops for the day once spend reaches this. 0 means no limit.',
  },
  'quick.enabled': {
    group: 'Quick scoring', type: 'bool', default: true,
    label: 'Quick-score every kept job',
    help: 'A quick first pass picks which jobs get a full score. Off: jobs are picked by resume similarity alone.',
  },
  'quick.model': {
    group: 'Quick scoring', plan: 'paid', type: 'model', default: 'gemini-3.1-flash-lite',
    label: 'Quick-score model',
  },
  'quick.minScoreForFull': {
    group: 'Quick scoring', type: 'int', default: 50, min: 0, max: 100,
    label: 'Lowest quick score worth a full score',
    help: 'Jobs below this are never fully scored, which keeps the full scores for likely matches.',
  },
  'quick.batchSize': {
    group: 'Quick scoring', type: 'int', default: 10, min: 1, max: 25,
    label: 'Jobs per quick-score request',
  },
  'quick.maxJobs': {
    group: 'Quick scoring', type: 'int', default: 500, min: 0, max: 3000,
    label: 'Max jobs quick-scored per run',
  },
  'free.full': {
    group: 'Free models', plan: 'free', type: 'models', default: ['gemini-3.8-flash', 'gemini-3.6-flash'],
    label: 'Full scores and letters',
    help: 'Google counts free calls per model. When the first has used up its day, the next takes over.',
  },
  'free.second': {
    group: 'Free models', plan: 'free', type: 'models', default: ['gemini-4-hydrogen'],
    label: 'Second look at the best',
    help: 'Also writes an application whose letter is older than your profile, so needs a new one.',
  },
  'free.write': {
    group: 'Free models', plan: 'free', type: 'models', default: ['gemini-3-flash-preview'],
    label: 'Tailored resumes and interview prep',
  },
  'free.quick': {
    group: 'Free models', plan: 'free', type: 'models', default: ['gemini-3.1-flash-lite'],
    label: 'Quick scores',
  },
  'free.backup': {
    group: 'Free models', plan: 'free', type: 'models', default: ['gemini-3.5-flash-lite'],
    label: 'Backup for all of them',
    help: 'Steps in when the ones above are used up for the day, or too busy to answer.',
  },
  'free.limits': {
    group: 'Free models', plan: 'free', type: 'limits', default: {},
    label: 'Limits that changed',
    help: 'Only when AI Studio shows other limits than Navlen counts with: {"model-id": {"rpm": 5, "rpd": 20}}, for requests a minute and a day.',
  },
  'models.flash': {
    group: 'Models', plan: 'paid', type: 'model', default: 'gemini-3-flash-preview',
    label: 'Full-score model',
  },
  'models.pro': {
    group: 'Models', plan: 'paid', type: 'model', default: 'gemini-3.1-pro-preview',
    label: 'Second-look model',
  },
  'models.pricing': {
    group: 'Models', plan: 'paid', type: 'pricing', default: {},
    label: 'Extra model prices',
    help: 'For models missing from the built-in price table: {"model-id": {"input": 0.25, "output": 1.5}} in USD per million tokens.',
  },
  'schedule.enabled': {
    group: 'Schedule', type: 'bool', default: true,
    label: 'Run automatically once a day',
    help: 'Needs the Windows scheduled task (npm run schedule:install).',
  },
  'schedule.time': {
    group: 'Schedule', type: 'time', default: '09:00',
    label: 'Run at (local time)',
    help: 'If the computer is off then, the run starts at the next hourly check.',
  },
  'digest.enabled': {
    group: 'Digest', type: 'bool', default: true,
    label: 'Email a digest after each scheduled run',
  },
  'digest.to': {
    group: 'Digest', type: 'email', default: '',
    label: 'Send the digest to',
    help: 'Empty means the Gmail address in .env.',
  },
  'digest.maxJobs': {
    group: 'Digest', type: 'int', default: 10, min: 1, max: 50,
    label: 'Matches listed in the digest',
  },
  'app.dashboardUrl': {
    group: 'Digest', type: 'url', default: 'http://localhost:5173',
    label: 'Dashboard address for digest links',
  },
  'filters.minSalaryUsd': {
    group: 'Filters', type: 'int', default: 30000, min: 0, max: 1000000,
    label: 'Reject jobs whose known salary is below (USD a year)',
  },
  'filters.otherRegions': {
    group: 'Filters', type: 'bool', default: true,
    label: 'Reject remote jobs that only hire in other regions',
    help: 'Like "Remote - United States" or "Europe Only" when you live elsewhere. If you are open to relocating, those that offer a visa or a move, or have an office too, stay.',
  },
  'tracker.followUpDays': {
    group: 'Follow-ups', type: 'int', default: 7, min: 0, max: 60,
    label: 'Remind me to follow up N days after applying',
    help: 'Marking a job applied sets the reminder; 0 turns it off. The digest lists reminders that are due.',
  },
  'autopilot.enabled': {
    group: 'Autopilot', type: 'bool', default: true,
    label: 'Write applications automatically',
    help: 'After scoring, the run writes a letter and tailors your resume for the best new jobs, and moves them to Ready. It never sends an application.',
  },
  'autopilot.minScore': {
    group: 'Autopilot', type: 'int', default: 75, min: 0, max: 100,
    label: 'Lowest score that gets an application',
    help: 'Jobs you mark interested get one whatever their score.',
  },
  'autopilot.kitsPerRun': {
    group: 'Autopilot', type: 'int', default: 5, min: 0, max: 20,
    label: 'Applications written per run',
    help: 'At most one per company in a run.',
  },
  'autopilot.syncInbox': {
    group: 'Autopilot', type: 'bool', default: true,
    label: 'Check Gmail every hour',
    help: 'Replies move jobs along: an interview invite to Interviewing, a rejection to Closed. Uses the scheduled task, and GMAIL_USER and GMAIL_APP_PASSWORD from .env.',
  },
  'sources.adzunaCountries': {
    group: 'Sources', type: 'list', default: ADZUNA_COUNTRIES,
    label: 'Adzuna countries',
    help: 'Two-letter country codes, comma-separated. Every Adzuna search runs in each.',
  },
};

const MODEL_ID = /^[a-z0-9][a-z0-9.\-]{1,79}$/i;

export class SettingError extends Error {}

/** Returns the normalized value, or throws SettingError with a readable message. */
export function validateSetting(key, raw) {
  const def = Object.hasOwn(SETTING_DEFS, key) ? SETTING_DEFS[key] : null;
  if (!def) throw new SettingError(`unknown setting "${key}"`);
  const fail = (msg) => { throw new SettingError(`${def.label}: ${msg}`); };
  switch (def.type) {
    case 'int':
    case 'number': {
      const n = typeof raw === 'string' && raw.trim() !== '' ? Number(raw) : raw;
      if (typeof n !== 'number' || !Number.isFinite(n)) fail('must be a number');
      if (def.type === 'int' && !Number.isInteger(n)) fail('must be a whole number');
      if (n < def.min || n > def.max) fail(`must be between ${def.min} and ${def.max}`);
      return n;
    }
    case 'bool':
      if (raw === true || raw === 'true') return true;
      if (raw === false || raw === 'false') return false;
      return fail('must be true or false');
    case 'time': {
      const s = String(raw ?? '').trim();
      if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(s)) fail('must be a time like 09:00');
      return s;
    }
    case 'model': {
      const s = String(raw ?? '').trim();
      if (!MODEL_ID.test(s)) fail('must be a model id like gemini-3.1-flash-lite');
      return s;
    }
    case 'models': {
      const ids = (Array.isArray(raw) ? raw : String(raw ?? '').split(',')).map((x) => String(x).trim()).filter(Boolean);
      if (!ids.length || ids.length > 8 || ids.some((id) => !MODEL_ID.test(id))) fail('must be model ids like gemini-3.8-flash, separated by commas');
      return [...new Set(ids)];
    }
    case 'limits': {
      const obj = typeof raw === 'string' ? safeJson(raw) : raw;
      if (!obj || typeof obj !== 'object' || Array.isArray(obj)) fail('must be a JSON object');
      for (const [model, limits] of Object.entries(obj)) {
        const entries = Object.entries(limits ?? {});
        if (!entries.length || entries.some(([k, v]) => !['rpm', 'tpm', 'rpd'].includes(k) || !Number.isInteger(v) || v < 1)) {
          fail(`"${model}" needs whole numbers for rpm, tpm or rpd`);
        }
      }
      return obj;
    }
    case 'email': {
      const s = String(raw ?? '').trim();
      if (s && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)) fail('must be an email address or empty');
      return s;
    }
    case 'url': {
      const s = String(raw ?? '').trim();
      try {
        const u = new URL(s);
        if (!/^https?:$/.test(u.protocol)) throw new Error();
      } catch { fail('must be an http(s) address'); }
      return s.replace(/\/+$/, '');
    }
    case 'list': {
      const items = (Array.isArray(raw) ? raw : String(raw ?? '').split(','))
        .map((x) => String(x).trim().toLowerCase()).filter(Boolean);
      if (items.length > 100) fail('at most 100 entries');
      if (key === 'sources.adzunaCountries' && items.some((c) => !/^[a-z]{2}$/.test(c))) fail('use two-letter country codes');
      return [...new Set(items)];
    }
    case 'pricing': {
      const obj = typeof raw === 'string' ? safeJson(raw) : raw;
      if (!obj || typeof obj !== 'object' || Array.isArray(obj)) fail('must be a JSON object');
      for (const [model, p] of Object.entries(obj)) {
        if (!Number.isFinite(p?.input) || !Number.isFinite(p?.output) || p.input < 0 || p.output < 0) {
          fail(`"${model}" needs numeric input and output prices`);
        }
      }
      return obj;
    }
    default:
      return fail('unsupported type');
  }
}

function safeJson(s) {
  try { return JSON.parse(s); } catch { return null; }
}

export function defaultSettings() {
  return Object.fromEntries(Object.entries(SETTING_DEFS).map(([k, d]) => [k, structuredClone(d.default)]));
}

async function readOverrides() {
  const p = await getDb();
  const [rows] = await p.query('SELECT setting_key, value FROM settings');
  const out = {};
  for (const r of rows) {
    if (!SETTING_DEFS[r.setting_key]) continue; // a setting that no longer exists
    try {
      out[r.setting_key] = validateSetting(r.setting_key, typeof r.value === 'string' ? safeJson(r.value) ?? r.value : r.value);
    } catch {
      // A stored value that no longer validates falls back to the default.
    }
  }
  return out;
}

let cached = null;
let cachedAt = 0;
const CACHE_MS = 5_000;

/** All settings as { key: value }. Cached for a few seconds; saveSetting clears the cache. */
export async function loadSettings({ fresh = false } = {}) {
  if (!fresh && cached && Date.now() - cachedAt < CACHE_MS) return cached;
  cached = { ...defaultSettings(), ...(await readOverrides()) };
  cachedAt = Date.now();
  return cached;
}

export async function listSettings() {
  const overrides = await readOverrides();
  const plan = isFree() ? 'free' : 'paid';
  return Object.entries(SETTING_DEFS).filter(([, def]) => !def.plan || def.plan === plan).map(([key, def]) => ({
    key,
    ...def,
    value: key in overrides ? overrides[key] : def.default,
    changed: key in overrides,
  }));
}

export async function saveSetting(key, raw) {
  const value = validateSetting(key, raw);
  const p = await getDb();
  await p.execute(
    `INSERT INTO settings (setting_key, value) VALUES (?, CAST(? AS JSON))
     ON DUPLICATE KEY UPDATE value = CAST(? AS JSON)`,
    [key, JSON.stringify(value), JSON.stringify(value)]
  );
  cached = null;
  return value;
}

export async function resetSetting(key) {
  if (!Object.hasOwn(SETTING_DEFS, key)) throw new SettingError(`unknown setting "${key}"`);
  const p = await getDb();
  await p.execute('DELETE FROM settings WHERE setting_key = ?', [key]);
  cached = null;
  return structuredClone(SETTING_DEFS[key].default);
}
