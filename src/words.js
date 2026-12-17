// Comparing words the way people write them: accents don't count, and "Cork" isn't in "Corkscrew".

export const stripAccents = (s) => String(s ?? '').normalize('NFD').replace(/\p{M}/gu, '');
export const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Matches any of these as a whole word. One that starts with a comma, like ", CA", follows a word. */
export function anyWord(items, flags = 'iu') {
  const words = items.map((w) => stripAccents(w).trim()).filter(Boolean);
  return words.length
    ? new RegExp(`(${words.map((w) => (w.startsWith(',') ? '' : '(?<![\\p{L}\\p{N}])') + escapeRe(w)).join('|')})(?![\\p{L}\\p{N}])`, flags)
    : null;
}

const SEP = '[\\s.\\-/_]?';

/**
 * A whole-word, case-insensitive pattern for a keyword with flexible separators and an
 * optional plural: "Node.js", "NodeJS" and "node js" all match each other, and "REST API"
 * matches "REST APIs".
 */
export function keywordPattern(keyword) {
  const parts = String(keyword ?? '').trim()
    .replace(/(\p{Ll})(\p{Lu})/gu, '$1 $2') // NodeJS → Node JS, GraphQL → Graph QL
    .replace(/(\p{L}{2})(js)$/iu, '$1 $2') // nodejs → node js
    .toLowerCase()
    .split(/[\s.\-/_]+/)
    .filter(Boolean)
    .map(escapeRe);
  if (!parts.length) return null;
  return new RegExp(`(?<![\\p{L}\\p{N}])${parts.join(SEP)}(?:e?s)?(?![\\p{L}\\p{N}])`, 'iu');
}
