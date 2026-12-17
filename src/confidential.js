// Client and project names under NDA must never appear in anything sent to employers:
// cover letters, ATS bullets, the tailored resume PDF, or the text the dashboard shows
// for copying.
//
// The names live in .env (CONFIDENTIAL_TERMS), not in the repo. Format: pairs separated
// by ";", each "name=>generic description", for example
//   CONFIDENTIAL_TERMS="Acme Pay Portal=>a payments developer portal;Acme=>a fintech client"
// A name without "=>" is replaced with "a client project". Longer names are matched first,
// so list the full product name and the company name separately.

let cached;

export function loadConfidentialTerms(raw = process.env.CONFIDENTIAL_TERMS) {
  if (!raw) return [];
  return raw
    .split(';')
    .map((pair) => pair.trim())
    .filter(Boolean)
    .map((pair) => {
      const [term, replacement] = pair.split('=>').map((s) => s?.trim());
      return { term, replacement: replacement || 'a client project' };
    })
    .filter((t) => t.term)
    .sort((a, b) => b.term.length - a.term.length);
}

function terms() {
  if (!cached) cached = loadConfidentialTerms();
  return cached;
}

function escapeRe(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function patternFor(term) {
  // Word-ish boundaries that also work for names with punctuation (e.g. "Acme-Pay", "Re:Build").
  return new RegExp(`(?<![\\p{L}\\p{N}])${escapeRe(term)}(?![\\p{L}\\p{N}])`, 'giu');
}

/** Replace every confidential name in a string with its generic description. */
export function redactConfidential(text, list = terms()) {
  if (text == null || !list.length) return text;
  let out = String(text);
  for (const { term, replacement } of list) out = out.replace(patternFor(term), replacement);
  // "the a leading platform" reads badly; drop the doubled article a replacement can create.
  return out.replace(/\b(the|a|an) (a|an|the) /gi, '$2 ');
}

/** Deep-redact strings inside arrays and plain objects (resume JSON, bullet lists). */
export function redactDeep(value, list = terms()) {
  if (!list.length) return value;
  if (typeof value === 'string') return redactConfidential(value, list);
  if (Array.isArray(value)) return value.map((v) => redactDeep(v, list));
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, redactDeep(v, list)]));
  }
  return value;
}

/** Names from the list that appear in the text. */
export function findConfidential(text, list = terms()) {
  if (!text || !list.length) return [];
  return list.filter(({ term }) => patternFor(term).test(String(text))).map((t) => t.term);
}
