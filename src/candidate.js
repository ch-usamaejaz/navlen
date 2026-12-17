// The candidate profile: where the candidate lives, what they need and what they want. The
// scoring prompts and the filter's home-country rules read it, so it is the one place to
// change them. It follows your resume until you change it in Settings → Profile; from then on it
// lives in candidate_profile (id = 1).
import { countryName } from './countries.js';
import { getDb } from './db.js';
import { loadResume } from './profiles.js';
import { skillsIn } from './skills.js';

export class ProfileError extends Error {}

const WORK_MODES = ['remote', 'hybrid', 'onsite'];

// type: text | bool | list (comma-separated in the UI) | lines (one per line).
export const PROFILE_FIELDS = {
  homeCountry: { type: 'text', group: 'Where you are', label: 'Country you live in', required: true, max: 60 },
  homeCity: { type: 'text', group: 'Where you are', label: 'City', max: 60 },
  homeCountryCities: {
    type: 'list', group: 'Where you are', label: 'Cities in that country',
    help: 'How a job is recognised as being in your country when its location names only a city.',
  },
  onsiteCities: {
    type: 'list', group: 'Where you are', label: 'Cities where you would work onsite or hybrid',
    help: 'Onsite and hybrid jobs elsewhere in your country are rejected. Empty means any city.',
  },
  needsVisaAbroad: { type: 'bool', group: 'Where you are', label: 'Needs visa sponsorship for onsite or hybrid jobs abroad' },
  openToRelocation: { type: 'bool', group: 'Where you are', label: 'Open to relocating abroad' },
  workModes: { type: 'list', group: 'What you want', label: 'Work modes', allowed: WORK_MODES, help: 'Any of: remote, hybrid, onsite.' },
  seniority: { type: 'text', group: 'What you want', label: 'Level you are applying at', required: true, max: 60 },
  targetRoles: { type: 'list', group: 'What you want', label: 'Roles you want' },
  excludedRoles: { type: 'list', group: 'What you want', label: 'Roles you do not want' },
  coreStack: {
    type: 'list', group: 'Stack', label: 'Your stack', required: true,
    help: 'A full score above 75 needs the posting to name at least one of these.',
  },
  avoidStacks: {
    type: 'list', group: 'Stack', label: 'Stacks you do not work in',
    help: 'A posting that requires one of these is capped at 50 (45 in the quick score).',
  },
  framing: {
    type: 'text', group: 'Applications', label: 'How applications present you', max: 300,
    help: 'Used in every cover letter and tailored resume.',
  },
  writingRules: {
    type: 'lines', group: 'Applications', label: 'Rules for cover letters and resumes',
    help: 'One per line. Every generated document follows them, whatever the prompt says. When you change them, an older letter is replaced the next time its application is written.',
  },
};

// What a profile starts as. Where you live comes from your resume (profileFromResume).
export const DEFAULT_PROFILE = Object.freeze({
  homeCountry: '',
  homeCity: '',
  homeCountryCities: [],
  onsiteCities: [],
  needsVisaAbroad: true,
  openToRelocation: true,
  workModes: ['remote', 'hybrid', 'onsite'],
  seniority: 'Senior',
  targetRoles: [],
  excludedRoles: [],
  coreStack: ['Vue', 'React', 'Node.js', 'TypeScript', 'JavaScript', 'Nuxt', 'Express', 'NestJS', 'Angular', 'GraphQL'],
  avoidStacks: ['Ruby on Rails', 'Elixir', 'Solidity', 'Go', 'iOS/Swift', 'Android/Kotlin', '.NET/C#',
    'embedded/C++', 'Python', 'Java', 'Scala'],
  framing: '',
  writingRules: [
    'Keep the client, product and project names the resume uses, but never add one it does not name; describe unnamed work generically.',
    'Use the resume\'s own wording for projects, and never invent experience, employers, dates or numbers.',
  ],
});

function cleanText(key, def, raw) {
  const v = String(raw ?? '').replace(/\s+/g, ' ').trim();
  if (def.required && !v) throw new ProfileError(`${def.label}: required`);
  if (v.length > (def.max || 200)) throw new ProfileError(`${def.label}: at most ${def.max || 200} characters`);
  return v;
}

function cleanList(key, def, raw, { lines = false } = {}) {
  let items;
  if (Array.isArray(raw)) items = raw;
  else if (raw == null) items = [];
  else items = String(raw).split(lines ? /\r?\n/ : /[,\n]/);
  const out = [];
  const seen = new Set();
  for (const item of items) {
    const v = String(item ?? '').replace(/\s+/g, ' ').trim().replace(/^[-•*]\s*/, '');
    if (!v) continue;
    const k = v.toLowerCase();
    if (seen.has(k)) continue;
    if (v.length > (lines ? 300 : 80)) throw new ProfileError(`${def.label}: "${v.slice(0, 40)}…" is too long`);
    if (def.allowed && !def.allowed.includes(k)) throw new ProfileError(`${def.label}: "${v}" is not one of ${def.allowed.join(', ')}`);
    seen.add(k);
    out.push(def.allowed ? k : v);
  }
  if (out.length > (lines ? 30 : 60)) throw new ProfileError(`${def.label}: too many entries`);
  if (def.required && !out.length) throw new ProfileError(`${def.label}: add at least one`);
  return out;
}

/**
 * Validate a whole profile. Unknown keys are dropped; missing keys take the defaults. `complete`
 * names the fields that have to be there when they are required: all of them, unless told otherwise.
 */
export function validateProfile(input, complete = Object.keys(PROFILE_FIELDS)) {
  if (!input || typeof input !== 'object') throw new ProfileError('profile must be an object');
  const out = {};
  for (const [key, field] of Object.entries(PROFILE_FIELDS)) {
    const def = { ...field, required: field.required && complete.includes(key) };
    const raw = key in input ? input[key] : DEFAULT_PROFILE[key];
    if (def.type === 'bool') out[key] = raw === true || raw === 'true' || raw === 1 || raw === '1';
    else if (def.type === 'text') out[key] = cleanText(key, def, raw);
    else out[key] = cleanList(key, def, raw, { lines: def.type === 'lines' });
  }
  out.homeCountry = countryName(out.homeCountry);
  return out;
}

/** What a job is built with, among all the skills a resume lists. */
const STACKS = new Set('JavaScript|TypeScript|Python|Java|Kotlin|Swift|Ruby|PHP|Rust|Scala|Elixir|Go|C#|C++|.NET|Dart|GraphQL|React|Next.js|Vue|Nuxt|Angular|Svelte|React Native|Flutter|Node.js|Express|NestJS|Django|Flask|FastAPI|Ruby on Rails|Laravel|Symfony|Spring Boot'.split('|'));

/** The level your last title names, or else the one your years come to. */
function levelOf({ experience, yearsOfExperience: years }) {
  const title = experience?.[0]?.title ?? '';
  if (/\b(?:senior|sr|lead|staff|principal|head|architect)\b/i.test(title) || years == null) return DEFAULT_PROFILE.seniority;
  if (/\b(?:junior|jr|intern|trainee|graduate|working student)\b/i.test(title) || years < 2) return 'Junior';
  return years < 5 ? 'Mid-level' : DEFAULT_PROFILE.seniority;
}

/**
 * The profile your resume gives: where you live (its location, "City, Country"), your level, your stack and
 * what its preferences say. The rest starts as shipped, without the stacks to avoid that are among your skills.
 */
export function profileFromResume(resume) {
  const prefs = resume.preferences || {};
  const place = String(resume.location || '').split(',').map((s) => s.trim()).filter(Boolean);
  const country = place.length > 1 ? countryName(place.at(-1)) : ''; // one name alone could be a city
  const city = country ? place[0] : '';
  const skills = new Set(Object.values(resume.skills || {}).flat().map((s) => String(s).toLowerCase()));
  const stack = skillsIn(Object.values(resume.skills || {}).flat().join('\n')).map((s) => s.skill.name).filter((name) => STACKS.has(name));
  return {
    ...DEFAULT_PROFILE,
    seniority: levelOf(resume),
    coreStack: stack.length > 1 ? stack : DEFAULT_PROFILE.coreStack,
    homeCountry: /^[A-Z]{2}$/.test(country) ? '' : country, // "Austin, TX" names a state
    homeCity: city,
    homeCountryCities: city ? [city] : [],
    onsiteCities: city ? [city] : [],
    needsVisaAbroad: prefs.needsVisaSponsorship ?? DEFAULT_PROFILE.needsVisaAbroad,
    openToRelocation: prefs.openToRelocation ?? DEFAULT_PROFILE.openToRelocation,
    targetRoles: prefs.rolesOfInterest ?? DEFAULT_PROFILE.targetRoles,
    excludedRoles: prefs.rolesToExclude ?? DEFAULT_PROFILE.excludedRoles,
    avoidStacks: DEFAULT_PROFILE.avoidStacks.filter((s) => !s.toLowerCase().split('/').some((name) => skills.has(name))),
  };
}

let cache = null;
let cachedAt = 0;

/** The stored profile, or what your resume says until you change something in Settings. */
export async function loadProfile({ fresh = false } = {}) {
  if (!fresh && cache && Date.now() - cachedAt < 5000) return cache;
  const p = await getDb();
  const [rows] = await p.query('SELECT data FROM candidate_profile WHERE id = 1');
  const known = rows.length ? parseJson(rows[0].data) : await loadResume().then(profileFromResume, () => null);
  // Keys added in later versions fall back to their defaults.
  cache = validateProfile({ ...DEFAULT_PROFILE, ...known }, []);
  cachedAt = Date.now();
  return cache;
}

export async function saveProfile(patch) {
  const current = await loadProfile({ fresh: true });
  const next = validateProfile({ ...current, ...(patch || {}) }, Object.keys(patch || {}));
  const p = await getDb();
  await p.execute(
    `INSERT INTO candidate_profile (id, data) VALUES (1, CAST(? AS JSON))
     ON DUPLICATE KEY UPDATE data = VALUES(data)`,
    [JSON.stringify(next)]
  );
  cache = null;
  return next;
}

export function listProfileFields(profile) {
  return Object.entries(PROFILE_FIELDS).map(([key, def]) => ({
    key, ...def, value: profile[key], default: DEFAULT_PROFILE[key],
  }));
}

const joinList = (items, fallback = 'none given') => (items?.length ? items.join(', ') : fallback);

/** Values the prompt templates can use as {{placeholders}}. */
export function profileVars(profile) {
  return {
    homeCountry: profile.homeCountry,
    homeCity: profile.homeCity || profile.homeCountry,
    onsiteCities: joinList(profile.onsiteCities, `anywhere in ${profile.homeCountry}`),
    workModes: joinList(profile.workModes),
    seniority: profile.seniority,
    coreStack: joinList(profile.coreStack),
    avoidStacks: joinList(profile.avoidStacks),
    targetRoles: joinList(profile.targetRoles),
    excludedRoles: joinList(profile.excludedRoles),
  };
}

/** The CANDIDATE CONTEXT block every scoring prompt starts from. */
export function candidateContext(profile) {
  const where = profile.homeCity ? `${profile.homeCity}, ${profile.homeCountry}` : profile.homeCountry;
  const lines = [
    `- Lives in ${where}${profile.openToRelocation ? ' and is open to relocating abroad' : ' and does not want to relocate abroad'}.`,
    profile.needsVisaAbroad
      ? `- Needs visa sponsorship for onsite or hybrid roles outside ${profile.homeCountry}. Remote-worldwide roles and roles in ${profile.homeCountry} need none.`
      : '- Does not need visa sponsorship.',
    `- Considers ${joinList(profile.workModes)} roles.`,
  ];
  if (profile.onsiteCities.length) {
    lines.push(`- Within ${profile.homeCountry}, works onsite or hybrid only in ${profile.onsiteCities.join(' or ')}; remote is fine anywhere.`);
  }
  lines.push(`- Applies at ${profile.seniority} level. ${profile.framing}`.trim());
  lines.push(`- Stack: ${joinList(profile.coreStack)}.`);
  if (profile.avoidStacks.length) lines.push(`- Does not work in: ${profile.avoidStacks.join(', ')}.`);
  if (profile.targetRoles.length) lines.push(`- Wants roles like: ${profile.targetRoles.join(', ')}.`);
  if (profile.excludedRoles.length) lines.push(`- Does not want: ${profile.excludedRoles.join(', ')}.`);
  return lines.join('\n');
}

/** The rules every generated cover letter and resume must follow. */
export function writingRulesBlock(profile) {
  if (!profile.writingRules.length) return '';
  return `WRITING RULES (follow every one in all generated text):\n${profile.writingRules.map((r) => `- ${r}`).join('\n')}`;
}

/** The resume as the prompts see it: its preferences come from the profile instead. */
export function resumeForPrompt(resume) {
  const { preferences, ...rest } = resume || {};
  return rest;
}

function parseJson(v) {
  if (v == null) return null;
  if (typeof v === 'object') return v;
  try { return JSON.parse(v); } catch { return null; }
}
