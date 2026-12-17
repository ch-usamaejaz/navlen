// Filter rules live in the filter_rules table (migrations/0003). A rule is either a whole
// word or phrase (is_regex = 0, spaces match any whitespace) or a case-insensitive
// JavaScript regex (is_regex = 1, matched exactly as written).
import { DEFAULT_FILTER_RULES } from './rule-defaults.js';

export const RULE_KINDS = {
  title_exclude: { label: 'Reject titles containing', appliesTo: 'title' },
  location_exclude: { label: 'Reject locations containing', appliesTo: 'location' },
  non_engineering: { label: 'Non-engineering roles', appliesTo: 'title, and job text at fetch time' },
  stack_exclude: { label: "Stacks you don't work in", appliesTo: 'title, and job text at fetch time' },
  engineering_signal: { label: 'Engineering signals (a job needs at least one)', appliesTo: 'title, tags and start of description' },
};

// Letters and digits on either side end a keyword, so "c++" and ".net" work as keywords
// and "intern" no longer matches "internal".
const BEFORE = '(?<![\\p{L}\\p{N}])';
const AFTER = '(?![\\p{L}\\p{N}])';

// Not "-": it only means something inside [...], which a word never is, and the "u" flag the
// rules compile with rejects \- outside brackets (that silently dropped rules like entry-level).
function escapeRegex(s) {
  return s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
}

export function ruleSource(rule) {
  if (Number(rule.is_regex)) return rule.pattern;
  const words = String(rule.pattern).trim().split(/\s+/).map(escapeRegex);
  return `${BEFORE}${words.join('\\s+')}${AFTER}`;
}

/** Returns an error message, or null when the rule is usable. */
export function validateRule(rule) {
  if (!RULE_KINDS[rule.kind]) return `unknown rule kind "${rule.kind}"`;
  const pattern = String(rule.pattern ?? '').trim();
  if (!pattern) return 'pattern is empty';
  if (pattern.length > 500) return 'pattern is longer than 500 characters';
  try {
    new RegExp(ruleSource({ ...rule, pattern }), 'iu');
  } catch (e) {
    return `invalid regex: ${e.message}`;
  }
  return null;
}

/** One case-insensitive regex per kind from the enabled rules; null when a kind has none. */
export function compileRules(rows) {
  const byKind = {};
  for (const r of rows) {
    if (r.enabled === 0 || r.enabled === false) continue;
    if (validateRule(r)) continue; // a bad row must not take the whole pipeline down
    (byKind[r.kind] ||= []).push(ruleSource(r));
  }
  const compiled = {};
  for (const kind of Object.keys(RULE_KINDS)) {
    const parts = byKind[kind] || [];
    compiled[kind] = parts.length ? new RegExp(parts.map((p) => `(?:${p})`).join('|'), 'iu') : null;
  }
  return compiled;
}

let active = null;

/** Rules loaded from the database for this run; the defaults until then (and in tests). */
export function setActiveRules(compiled) {
  active = compiled;
}

export function activeRules() {
  if (!active) active = compileRules(DEFAULT_FILTER_RULES);
  return active;
}
