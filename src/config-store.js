// Reads and edits the runtime configuration tables from migrations/0003: sources,
// search_queries, company_boards, filter_rules and company_flags.
import { getDb } from './db.js';
import { validateRule, RULE_KINDS, compileRules, setActiveRules } from './rules.js';
import { normalizeCompany } from './ranking.js';

export class ConfigError extends Error {}

export const SEARCHABLE_SOURCES = ['linkedin', 'jooble', 'adzuna'];
export const BOARD_ATS = ['greenhouse', 'ashby', 'lever'];
// A board that answers 404 this many runs in a row is switched off.
const BOARD_404_LIMIT = 3;

const bool = (v) => v === true || v === 1 || v === '1' || v === 'true';
const parseJson = (v) => {
  if (v == null || typeof v === 'object') return v ?? null;
  try { return JSON.parse(v); } catch { return null; }
};

export const companyFlagKey = normalizeCompany;

// --- sources -------------------------------------------------------------------------

export async function listSources() {
  const p = await getDb();
  const [rows] = await p.query('SELECT name, enabled, updated_at FROM sources ORDER BY name');
  return rows.map((r) => ({ name: r.name, enabled: bool(r.enabled), updatedAt: r.updated_at }));
}

/** Map of source name → enabled. Sources missing from the table count as enabled. */
export async function getSourceSwitches() {
  const rows = await listSources();
  return new Map(rows.map((r) => [r.name, r.enabled]));
}

export async function setSourceEnabled(name, enabled) {
  const p = await getDb();
  const [r] = await p.execute('UPDATE sources SET enabled = ? WHERE name = ?', [bool(enabled) ? 1 : 0, name]);
  if (!r.affectedRows) throw new ConfigError(`unknown source "${name}"`);
}

// --- search queries ------------------------------------------------------------------

function toQuery(r) {
  return {
    id: r.id, source: r.source, keywords: r.keywords, location: r.location,
    params: parseJson(r.params), enabled: bool(r.enabled),
    lastRunAt: r.last_run_at, lastCount: r.last_count, lastError: r.last_error,
  };
}

export async function listSearchQueries({ enabledOnly = false } = {}) {
  const p = await getDb();
  const [rows] = await p.query(
    `SELECT * FROM search_queries ${enabledOnly ? 'WHERE enabled = 1' : ''} ORDER BY source, location, keywords`
  );
  return rows.map(toQuery);
}

export function cleanQuery(input, existing = {}) {
  const q = { ...existing, ...input };
  const source = String(q.source || '').trim().toLowerCase();
  if (!SEARCHABLE_SOURCES.includes(source)) throw new ConfigError(`source must be one of ${SEARCHABLE_SOURCES.join(', ')}`);
  const keywords = String(q.keywords || '').trim().replace(/\s+/g, ' ');
  if (!keywords) throw new ConfigError('keywords are required');
  if (keywords.length > 255) throw new ConfigError('keywords are longer than 255 characters');
  const location = String(q.location || '').trim();
  if (location.length > 120) throw new ConfigError('location is longer than 120 characters');
  let params = q.params ?? null;
  if (source === 'linkedin') {
    const level = params?.f_E == null || params.f_E === '' ? null : String(params.f_E);
    // LinkedIn experience levels: 1 internship … 4 mid-senior, 5 director, 6 executive.
    if (level && !/^[1-6](,[1-6])*$/.test(level)) throw new ConfigError('LinkedIn experience level must be 1-6 (e.g. 4 or 4,5)');
    params = level ? { f_E: level } : null;
  } else {
    params = null;
  }
  return { source, keywords, location, params, enabled: q.enabled === undefined ? true : bool(q.enabled) };
}

export async function createSearchQuery(input) {
  const q = cleanQuery(input);
  const p = await getDb();
  try {
    const [r] = await p.execute(
      'INSERT INTO search_queries (source, keywords, location, params, enabled) VALUES (?, ?, ?, ?, ?)',
      [q.source, q.keywords, q.location, q.params ? JSON.stringify(q.params) : null, q.enabled ? 1 : 0]
    );
    return { id: r.insertId, ...q };
  } catch (e) {
    if (e.code === 'ER_DUP_ENTRY') throw new ConfigError('that search already exists');
    throw e;
  }
}

export async function updateSearchQuery(id, patch) {
  const p = await getDb();
  const [[row]] = await p.query('SELECT * FROM search_queries WHERE id = ?', [id]);
  if (!row) throw new ConfigError('search not found');
  const q = cleanQuery(patch, toQuery(row));
  try {
    await p.execute(
      'UPDATE search_queries SET source = ?, keywords = ?, location = ?, params = ?, enabled = ? WHERE id = ?',
      [q.source, q.keywords, q.location, q.params ? JSON.stringify(q.params) : null, q.enabled ? 1 : 0, id]
    );
  } catch (e) {
    if (e.code === 'ER_DUP_ENTRY') throw new ConfigError('that search already exists');
    throw e;
  }
  return { id: Number(id), ...q };
}

export async function deleteSearchQuery(id) {
  const p = await getDb();
  await p.execute('DELETE FROM search_queries WHERE id = ?', [id]);
}

/** results: [{ id, count, error }] from one run. */
export async function recordSearchResults(results) {
  if (!results?.length) return;
  const p = await getDb();
  for (const r of results) {
    await p.execute(
      'UPDATE search_queries SET last_run_at = NOW(), last_count = ?, last_error = ? WHERE id = ?',
      [r.error ? null : r.count, r.error ? String(r.error).slice(0, 500) : null, r.id]
    );
  }
}

// --- company boards ------------------------------------------------------------------

function toBoard(r) {
  return {
    id: r.id, company: r.company, ats: r.ats, slug: r.slug, enabled: bool(r.enabled),
    lastRunAt: r.last_run_at, lastCount: r.last_count, lastError: r.last_error,
    consecutiveFailures: r.consecutive_failures,
  };
}

export async function listCompanyBoards({ enabledOnly = false } = {}) {
  const p = await getDb();
  const [rows] = await p.query(
    `SELECT * FROM company_boards ${enabledOnly ? 'WHERE enabled = 1' : ''} ORDER BY company, ats`
  );
  return rows.map(toBoard);
}

// The whole address of a board works too, with or without a job behind it.
const BOARD_ADDRESS = /^(?:https?:\/\/)?(?:(?:job-)?boards\.(greenhouse)\.io|jobs\.(ashby)hq\.com|jobs\.(lever)\.co)\/(?:embed\/job_board\/?\?for=)?([^/?#&]+)/i;

export function cleanBoard(input, existing = {}) {
  const b = { ...existing, ...input };
  const company = String(b.company || '').trim();
  if (!company) throw new ConfigError('company name is required');
  if (company.length > 255) throw new ConfigError('company name is too long');
  const [, greenhouse, ashby, lever, named] = BOARD_ADDRESS.exec(String(b.slug || '').trim()) ?? [];
  const ats = String(greenhouse || ashby || lever || b.ats || '').trim().toLowerCase();
  if (!BOARD_ATS.includes(ats)) throw new ConfigError(`board type must be one of ${BOARD_ATS.join(', ')}`);
  const slug = String(named || b.slug || '').trim();
  if (!/^[a-z0-9][a-z0-9._-]{0,119}$/i.test(slug)) throw new ConfigError('board id may only contain letters, digits, dots, dashes and underscores, or be the address of a Greenhouse, Ashby or Lever board');
  return { company, ats, slug, enabled: b.enabled === undefined ? true : bool(b.enabled) };
}

export async function createCompanyBoard(input) {
  const b = cleanBoard(input);
  const p = await getDb();
  try {
    const [r] = await p.execute(
      'INSERT INTO company_boards (company, ats, slug, enabled) VALUES (?, ?, ?, ?)',
      [b.company, b.ats, b.slug, b.enabled ? 1 : 0]
    );
    return { id: r.insertId, ...b };
  } catch (e) {
    if (e.code === 'ER_DUP_ENTRY') throw new ConfigError('that board is already in the list');
    throw e;
  }
}

export async function updateCompanyBoard(id, patch) {
  const p = await getDb();
  const [[row]] = await p.query('SELECT * FROM company_boards WHERE id = ?', [id]);
  if (!row) throw new ConfigError('board not found');
  const b = cleanBoard(patch, toBoard(row));
  // Turning a board back on gives it a fresh start.
  const reset = b.enabled && !bool(row.enabled);
  await p.execute(
    `UPDATE company_boards SET company = ?, ats = ?, slug = ?, enabled = ?
       ${reset ? ', consecutive_failures = 0, last_error = NULL' : ''} WHERE id = ?`,
    [b.company, b.ats, b.slug, b.enabled ? 1 : 0, id]
  );
  return { id: Number(id), ...b };
}

export async function deleteCompanyBoard(id) {
  const p = await getDb();
  await p.execute('DELETE FROM company_boards WHERE id = ?', [id]);
}

/** results: [{ id, count, error, notFound }]. Returns the boards switched off by this run. */
export async function recordBoardResults(results) {
  const disabled = [];
  if (!results?.length) return disabled;
  const p = await getDb();
  for (const r of results) {
    if (!r.error) {
      await p.execute(
        'UPDATE company_boards SET last_run_at = NOW(), last_count = ?, last_error = NULL, consecutive_failures = 0 WHERE id = ?',
        [r.count, r.id]
      );
      continue;
    }
    // Timeouts and 5xx are the network's fault; only "board not found" counts towards disabling.
    await p.execute(
      `UPDATE company_boards SET last_run_at = NOW(), last_error = ?,
         consecutive_failures = IF(?, consecutive_failures + 1, consecutive_failures) WHERE id = ?`,
      [String(r.error).slice(0, 500), r.notFound ? 1 : 0, r.id]
    );
    if (r.notFound) {
      const [res] = await p.execute(
        `UPDATE company_boards SET enabled = 0,
           last_error = CONCAT('Switched off after ', ?, ' runs in a row returned 404. ', COALESCE(last_error, ''))
         WHERE id = ? AND enabled = 1 AND consecutive_failures >= ?`,
        [BOARD_404_LIMIT, r.id, BOARD_404_LIMIT]
      );
      if (res.affectedRows) disabled.push(r.id);
    }
  }
  return disabled;
}

// --- filter rules --------------------------------------------------------------------

function toRule(r) {
  return { id: r.id, kind: r.kind, pattern: r.pattern, is_regex: bool(r.is_regex) ? 1 : 0, enabled: bool(r.enabled), note: r.note };
}

export async function listFilterRules({ enabledOnly = false } = {}) {
  const p = await getDb();
  const [rows] = await p.query(
    `SELECT * FROM filter_rules ${enabledOnly ? 'WHERE enabled = 1' : ''} ORDER BY kind, is_regex, pattern`
  );
  return rows.map(toRule);
}

export function cleanRule(input, existing = {}) {
  const r = { ...existing, ...input };
  const rule = {
    kind: String(r.kind || '').trim(),
    pattern: String(r.pattern ?? '').trim(),
    is_regex: bool(r.is_regex) ? 1 : 0,
    enabled: r.enabled === undefined ? true : bool(r.enabled),
    note: r.note ? String(r.note).trim().slice(0, 255) : null,
  };
  if (!rule.is_regex) rule.pattern = rule.pattern.toLowerCase().replace(/\s+/g, ' ');
  const err = validateRule(rule);
  if (err) throw new ConfigError(err);
  return rule;
}

export async function createFilterRule(input) {
  const rule = cleanRule(input);
  const p = await getDb();
  try {
    const [r] = await p.execute(
      'INSERT INTO filter_rules (kind, pattern, is_regex, enabled, note) VALUES (?, ?, ?, ?, ?)',
      [rule.kind, rule.pattern, rule.is_regex, rule.enabled ? 1 : 0, rule.note]
    );
    return { id: r.insertId, ...rule };
  } catch (e) {
    if (e.code === 'ER_DUP_ENTRY') throw new ConfigError('that rule already exists');
    throw e;
  }
}

export async function updateFilterRule(id, patch) {
  const p = await getDb();
  const [[row]] = await p.query('SELECT * FROM filter_rules WHERE id = ?', [id]);
  if (!row) throw new ConfigError('rule not found');
  const rule = cleanRule(patch, toRule(row));
  try {
    await p.execute(
      'UPDATE filter_rules SET kind = ?, pattern = ?, is_regex = ?, enabled = ?, note = ? WHERE id = ?',
      [rule.kind, rule.pattern, rule.is_regex, rule.enabled ? 1 : 0, rule.note, id]
    );
  } catch (e) {
    if (e.code === 'ER_DUP_ENTRY') throw new ConfigError('that rule already exists');
    throw e;
  }
  return { id: Number(id), ...rule };
}

export async function deleteFilterRule(id) {
  const p = await getDb();
  await p.execute('DELETE FROM filter_rules WHERE id = ?', [id]);
}

export { RULE_KINDS };

/** Compile the enabled filter rules and make them the ones the filters use. */
export async function loadActiveRules() {
  const rows = await listFilterRules({ enabledOnly: true });
  setActiveRules(compileRules(rows));
  return rows.length;
}

// --- company flags -------------------------------------------------------------------

export async function listCompanyFlags() {
  const p = await getDb();
  const [rows] = await p.query('SELECT * FROM company_flags ORDER BY company');
  return rows.map((r) => ({
    key: r.company_key, company: r.company, hidden: bool(r.hidden),
    visaSponsor: r.visa_sponsor == null ? null : bool(r.visa_sponsor), note: r.note, updatedAt: r.updated_at,
  }));
}

/** { hidden: Set, visaSponsors: Set } of company keys. */
export async function getCompanyFlagSets() {
  const p = await getDb();
  const [rows] = await p.query('SELECT company_key, hidden, visa_sponsor FROM company_flags WHERE hidden = 1 OR visa_sponsor = 1');
  const hidden = new Set();
  const visaSponsors = new Set();
  for (const r of rows) {
    if (bool(r.hidden)) hidden.add(r.company_key);
    if (bool(r.visa_sponsor)) visaSponsors.add(r.company_key);
  }
  return { hidden, visaSponsors };
}

/** patch: { hidden?, visaSponsor?, note? }; fields left out keep their value. */
export async function setCompanyFlag(company, patch) {
  const key = typeof company === 'string' && companyFlagKey(company);
  if (!key) throw new ConfigError('company name is required');
  const p = await getDb();
  const [[row]] = await p.query('SELECT * FROM company_flags WHERE company_key = ?', [key]);
  const hidden = patch.hidden === undefined ? bool(row?.hidden) : bool(patch.hidden);
  const visa = patch.visaSponsor === undefined ? row?.visa_sponsor ?? null
    : patch.visaSponsor === null ? null : (bool(patch.visaSponsor) ? 1 : 0);
  const note = patch.note === undefined ? row?.note ?? null : (patch.note ? String(patch.note).slice(0, 255) : null);
  await p.execute(
    `INSERT INTO company_flags (company_key, company, hidden, visa_sponsor, note) VALUES (?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE hidden = ?, visa_sponsor = ?, note = ?`,
    [key, String(company).trim().slice(0, 255), hidden ? 1 : 0, visa, note, hidden ? 1 : 0, visa, note]
  );
  return { key, company: String(company).trim(), hidden, visaSponsor: visa == null ? null : bool(visa), note };
}
