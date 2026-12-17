// On Google's free tier people may read what is sent, and it may train its models. So what says who
// you are stays here: your name, contact details, employers, schools and certificate numbers go out
// as stand-ins like CANDIDATE_NAME and EMPLOYER_1, and the answer gets the real ones back.
import { loadResume } from './profiles.js';

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const clean = (v) => (typeof v === 'string' ? v.trim() : '');
const inJson = (s) => JSON.stringify(s).slice(1, -1);

// Top-level resume fields that don't say who you are. Any other text there is a name, an address or
// a link, whatever it is called. Where you live is in the prompt anyway: the visa rules need it.
const NOT_PERSONAL = new Set(['summary', 'headline', 'title', 'location']);

/** [real, stand-in] pairs for everything in these resumes that says who you are, longest first. */
export function standIns(resumes) {
  const pairs = new Map(); // as the resume writes it → its stand-in
  const add = (value, name) => { if (value.length > 2 && !pairs.has(value)) pairs.set(value, name); };
  const numbered = (kind) => {
    const seen = new Map();
    return (raw) => {
      const value = clean(raw);
      if (!value) return;
      const key = value.toLowerCase();
      if (!seen.has(key)) seen.set(key, `${kind}_${seen.size + 1}`);
      add(value, seen.get(key));
      // "Acme Pay (contract)" is "Acme Pay" in a sentence.
      const short = value.split(/\s*[(,|]|\s[-–—]\s/)[0].trim();
      if (short.length > 3) add(short, seen.get(key));
    };
  };
  const [employer, school, credential] = ['EMPLOYER', 'SCHOOL', 'CREDENTIAL'].map(numbered);
  for (const r of resumes.filter(Boolean)) {
    for (const [key, value] of Object.entries(r)) {
      if (NOT_PERSONAL.has(key) || !clean(value)) continue;
      add(clean(value), `CANDIDATE_${key.replace(/([a-z])([A-Z])/g, '$1_$2').toUpperCase()}`);
    }
    for (const e of r.experience || []) employer(e.company);
    for (const e of r.education || []) school(e.institution);
    for (const c of r.certifications || []) credential(c.credentialId);
  }
  return [...pairs].sort((a, b) => b[0].length - a[0].length);
}

const NOTE = 'Names are replaced by stand-ins such as CANDIDATE_NAME and EMPLOYER_1. Where a name belongs in your answer, write its stand-in exactly as it is here.\n\n';

export function createMask(resumes) {
  const pairs = standIns(resumes);
  // The prompts carry the resume as JSON, where a quote in a name is written \".
  const written = pairs.flatMap(([real, name]) => [...new Set([real, inJson(real)])].map((w) => [w, name]));
  const byReal = new Map(written.map(([real, name]) => [real.toLowerCase(), name]));
  // Whole words only. In JSON a new line is written \n, so a name may come right after that n.
  const reals = written.length
    ? new RegExp(`(?<=^|[^\\p{L}\\p{N}]|\\\\[bfnrt])(?:${written.map(([real]) => escapeRe(real)).join('|')})(?![\\p{L}\\p{N}])`, 'giu') : null;

  // Going back, the shortest way the resume writes it wins: "At Acme Pay I built", not "At Acme Pay (contract)".
  const byName = new Map(pairs.map(([real, name]) => [name, real]));
  // In any case, and "Employer 1" too; but not "the candidate phone screen" in a sentence.
  const names = byName.size
    ? new RegExp(`(?:${[...byName.keys()].map((n) => (/\d$/.test(n) ? n.replace('_', '[_ ]') : n)).join('|')})(?![a-z0-9])`, 'gi') : null;
  const own = byName.get('CANDIDATE_NAME');

  const hide = (text) => (reals ? String(text).replace(reals, (real) => byReal.get(real.toLowerCase()) ?? real) : String(text));
  return {
    /** The text with stand-ins. */
    hide,
    /** The same for a prompt, which also says what the stand-ins are. */
    hidePrompt: (text) => (reals ? NOTE + hide(text) : String(text)),
    /** A JSON answer with the real names back in it. */
    reveal(json) {
      let out = String(json ?? '');
      if (names) out = out.replace(names, (name) => inJson(byName.get(name.toUpperCase().replace(' ', '_'))));
      // Now and then a letter is signed with a blank to fill in.
      return own ? out.replace(/\[\s*(?:your|my|candidate(?:'s)?)?\s*(?:full\s+)?name\s*\]/gi, () => inJson(own)) : out;
    },
  };
}

let mine = { resumes: [], mask: null };
/** The mask for your own resumes: the base one, and any per role. A resume that changed gets a new one. */
export async function resumeMask() {
  const resumes = await Promise.all(['default', 'fullstack', 'frontend', 'backend'].map((p) => loadResume(p).catch(() => null)));
  if (!mine.mask || resumes.some((r, i) => r !== mine.resumes[i])) mine = { resumes, mask: createMask(resumes) };
  return mine.mask;
}
