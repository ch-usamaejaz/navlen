// Editable, versioned prompt text (prompt_versions). Each kind has one active version;
// saving creates a new version instead of editing one, so every score can be traced to
// the prompt that produced it. The templates hold the judgement (rubric, caps, tailoring
// guidance); the code around them adds the candidate context, the writing rules, the
// resume, the job and the output format, which the parsers depend on.
import { getDb } from './db.js';

export class PromptError extends Error {}

export const PROMPT_KINDS = {
  full_score: {
    label: 'Full score',
    help: 'The rubric for the full score: bands, visa reasoning, caps, and what the cover letter should cover. That last part also guides a letter written anew with an application.',
  },
  quick_score: {
    label: 'Quick score',
    help: 'Instructions for the cheap first pass that ranks every kept job.',
  },
  tailor: {
    label: 'Resume tailoring',
    help: 'How your resume is rewritten for one posting.',
  },
};

// {{name}} placeholders a template may use; candidate.js profileVars() supplies them.
export const PLACEHOLDERS = {
  homeCountry: 'Country you live in',
  homeCity: 'Your city',
  onsiteCities: 'Cities where you work onsite or hybrid',
  workModes: 'Work modes you consider',
  seniority: 'Level you apply at',
  coreStack: 'Your stack',
  avoidStacks: 'Stacks you do not work in',
  targetRoles: 'Roles you want',
  excludedRoles: 'Roles you do not want',
};

export const DEFAULT_PROMPTS = {
  full_score: `Score how well this job fits the candidate, from 0 to 100. Be honest; don't inflate.
- 90-100: near-perfect match on stack, seniority and location. Apply immediately.
- 75-89: strong match with minor gaps, such as one missing technology. Worth applying.
- 60-74: decent match. Apply if interested.
- 40-59: partial match: some transferable skills but notable gaps.
- 0-39: poor match. Skip.

Work mode and visa:
- Remote-worldwide, or located in {{homeCountry}}: no location or visa penalty.
- Onsite or hybrid, and the posting mentions visa sponsorship, a relocation package, global mobility, H-1B, TN, Skilled Worker or similar: add 5 and mention the visa support.
- Onsite or hybrid, and the posting says nothing about visas: use what you know about this company instead of a generic caveat.
  * On the known visa sponsor list (see above), or a major US or EU tech company, large IT consultancy, big bank or well-funded startup with a public H-1B history: treat it as visa-friendly, with no cap.
  * Small or unknown, with no public sponsorship record, or a staffing agency, recruiter or local LLC: cap at 55, and say "[Company] has no public sponsorship history; verify before applying."
  * A local firm with no international hiring history, for a role outside its own country: cap at 50.
- The posting rules out sponsorship ("must already be authorized", "citizens only", "no sponsorship", "cannot sponsor"): cap at 30, with the red flag "no visa sponsorship".
A score above 75 must mean "apply now with confidence". If the visa is genuinely doubtful, the score must show it.

Caps and penalties:
- Junior, intern or entry-level title: cap at 25.
- A hard requirement on a stack the candidate doesn't work in ({{avoidStacks}}): cap at 50.
- Mainly AI/ML engineering, data engineering, MLOps or model training (Python, Scala, Spark, PyTorch, TensorFlow, MLflow, Airflow, Kafka Streams): cap at 55, with the red flag "stack mismatch: AI/ML focus vs the candidate's JS web background".
- Mainly data infrastructure, distributed systems or database internals (Scala on Spark, Rust systems, low-level performance work): cap at 55, with a similar red flag.
- Companies known mainly for data or ML platforms (Databricks, Snowflake, Confluent, MongoDB internals, AI research labs, Scale AI): their core roles are usually Python, Scala or Java. Don't go above 65 unless the posting says full-stack, frontend, Node.js, TypeScript or web app.
- A description under 500 characters: cap at 65 and say "The posting is too thin to judge the stack."
- Don't go above 75 unless the posting names at least one of the candidate's stack ({{coreStack}}), or full-stack JavaScript, frontend or web.
- Salary clearly below market for the level (under $30k a year): subtract 10.

Cover letter: 200-350 words of plain text, addressed to the hiring team. Refer to 1-2 relevant projects from the resume, in the resume's own wording, and to 2-3 of the posting's technical keywords. End with the candidate's availability and where they are based ({{homeCity}}, {{homeCountry}}).`,

  quick_score: `Give every job a quick fit score from 0 to 100 and a one-sentence reason. The best jobs get a careful second review, so rank honestly: a wrong high score wastes that review and a wrong low score hides a good job.

SCORE BANDS:
- 85-100: {{seniority}}-level web engineering role in the candidate's stack ({{coreStack}}, full-stack or frontend) that fits the resume, and remote-worldwide, in {{homeCountry}}, or at a company likely to sponsor a visa.
- 70-84: strong fit with a minor gap.
- 50-69: partial fit, or a good fit with an open question (visa, location, little detail).
- 0-49: wrong stack, wrong seniority, not hands-on engineering, or ruled out by location or visa.

CAPS (the score may not go above these):
- Junior, intern, graduate, associate or entry-level role, including titles with a level "I" or "1" (for example "Engineer I"): 25.
- Not hands-on software engineering (solutions, sales, pre-sales or support engineer, data science, IT or system administration, QA-only, product or project management): 40.
- The main stack is one the candidate doesn't work in ({{avoidStacks}}), or ML or data engineering: 45.
- Says it cannot sponsor a visa or needs existing work authorization, and the role is not remote-worldwide or in {{homeCountry}}: 30.
- Remote but limited to a country or region that excludes {{homeCountry}} (for example "US only" or "remote within the EU"): 50.
- Onsite or hybrid outside {{homeCountry}} at a small or unknown company that is not marked [known visa sponsor]: 55.
- The text never names the candidate's stack ({{coreStack}}) and doesn't say frontend or full-stack web: 65. Large companies hire for every stack, so judge this team's stack from the text, not the company's name.
- No description, only a title: judge from the title and company, at most 70.`,

  tailor: `Tailor the candidate's resume to this posting so it gets through applicant tracking systems and reads well to a recruiter. Change the emphasis and the wording, never the facts.
- Summary: rewrite it in 2-4 sentences for this role, leading with the experience that matters most here. Use only facts the resume states.
- Skills: within each category, put the skills this posting asks for first. Use only skills that are already in the resume; never add one.
- Experience: for each role, reorder and reword its highlights so the parts relevant to this posting come first, using the posting's terms where the original highlight already supports them. Every highlight must restate facts from that role's original highlights: don't add technologies, responsibilities, outcomes or numbers, and don't change what was built (an API stays an API, a backend stays a backend). Keep 3-5 highlights for the two most recent roles and 1-3 for older ones; drop the least relevant ones rather than inventing new ones.
- Keywords: list the 12-20 terms from the posting that an applicant tracking system is most likely to look for (technologies, practices, domain terms), most important first. A keyword the resume can't honestly support stays missing; don't work it in.`,
};

/** What a full-score prompt says about the letter: everything from its line that starts with "Cover letter". */
export function letterPart(template) {
  const start = (t) => t.search(/^\W*cover letter/im);
  const from = start(template) >= 0 ? template : DEFAULT_PROMPTS.full_score;
  return from.slice(start(from)).trim();
}

const PLACEHOLDER_RE = /\{\{\s*([A-Za-z]+)\s*\}\}/g;

export function unknownPlaceholders(body) {
  return [...new Set([...String(body).matchAll(PLACEHOLDER_RE)].map((m) => m[1]))]
    .filter((name) => !(name in PLACEHOLDERS));
}

export function renderTemplate(body, vars) {
  return String(body).replace(PLACEHOLDER_RE, (whole, name) => (name in vars ? String(vars[name]) : whole));
}

export function validatePromptBody(kind, body) {
  if (!PROMPT_KINDS[kind]) throw new PromptError(`unknown prompt: ${kind}`);
  const text = String(body ?? '').replace(/\r\n/g, '\n').trim();
  if (text.length < 40) throw new PromptError('the prompt is too short');
  if (text.length > 20000) throw new PromptError('the prompt is longer than 20,000 characters');
  const unknown = unknownPlaceholders(text);
  if (unknown.length) {
    throw new PromptError(`unknown placeholder${unknown.length > 1 ? 's' : ''}: ${unknown.map((n) => `{{${n}}}`).join(', ')}. Available: ${Object.keys(PLACEHOLDERS).map((n) => `{{${n}}}`).join(', ')}`);
  }
  return text;
}

let cache = null;
let cachedAt = 0;

async function seedMissing(p) {
  const [rows] = await p.query('SELECT DISTINCT kind FROM prompt_versions');
  const have = new Set(rows.map((r) => r.kind));
  for (const kind of Object.keys(PROMPT_KINDS)) {
    if (have.has(kind)) continue;
    await p.execute(
      `INSERT IGNORE INTO prompt_versions (kind, version, body, note, active) VALUES (?, 1, ?, 'The built-in prompt', 1)`,
      [kind, DEFAULT_PROMPTS[kind]]
    );
  }
}

/** { kind: { id, version, body } } for the active version of every kind. */
export async function loadActivePrompts({ fresh = false } = {}) {
  if (!fresh && cache && Date.now() - cachedAt < 5000) return cache;
  const p = await getDb();
  await seedMissing(p);
  const [rows] = await p.query('SELECT id, kind, version, body FROM prompt_versions WHERE active = 1');
  const out = {};
  for (const r of rows) out[r.kind] = { id: r.id, version: r.version, body: r.body };
  for (const kind of Object.keys(PROMPT_KINDS)) {
    // Every kind is seeded above, so this only covers a row deactivated by hand.
    out[kind] ??= { id: null, version: 0, body: DEFAULT_PROMPTS[kind] };
  }
  cache = out;
  cachedAt = Date.now();
  return out;
}

/** Every kind with its versions, newest first, and how many scores or kits each produced. */
export async function listPrompts() {
  await loadActivePrompts({ fresh: true });
  const p = await getDb();
  const [rows] = await p.query(
    `SELECT v.id, v.kind, v.version, v.body, v.note, v.active, v.created_at,
            (SELECT COUNT(*) FROM scored_jobs s
              WHERE s.prompt_version_id = v.id OR s.pro_prompt_version_id = v.id OR s.quick_prompt_version_id = v.id) AS uses,
            (SELECT COUNT(*) FROM application_kits k WHERE k.prompt_version_id = v.id) AS kit_uses
     FROM prompt_versions v ORDER BY v.kind, v.version DESC`
  );
  return Object.entries(PROMPT_KINDS).map(([kind, meta]) => ({
    kind,
    ...meta,
    default: DEFAULT_PROMPTS[kind],
    versions: rows.filter((r) => r.kind === kind).map((r) => ({
      id: r.id,
      version: r.version,
      body: r.body,
      note: r.note,
      active: !!r.active,
      createdAt: r.created_at,
      uses: Number(r.uses) + Number(r.kit_uses),
    })),
  }));
}

/** Save body as the next version of kind and make it active. */
export async function savePromptVersion(kind, body, note) {
  const text = validatePromptBody(kind, body);
  const p = await getDb();
  const conn = await p.getConnection();
  try {
    await conn.beginTransaction();
    const [[{ next }]] = await conn.query(
      'SELECT COALESCE(MAX(version), 0) + 1 AS next FROM prompt_versions WHERE kind = ? FOR UPDATE', [kind]
    );
    const [[active]] = await conn.query('SELECT body FROM prompt_versions WHERE kind = ? AND active = 1', [kind]);
    if (active && active.body === text) throw new PromptError('nothing changed: this is the active prompt');
    await conn.execute('UPDATE prompt_versions SET active = 0 WHERE kind = ?', [kind]);
    const [r] = await conn.execute(
      'INSERT INTO prompt_versions (kind, version, body, note, active) VALUES (?, ?, ?, ?, 1)',
      [kind, next, text, String(note ?? '').trim().slice(0, 255) || null]
    );
    await conn.commit();
    cache = null;
    return { id: r.insertId, kind, version: Number(next) };
  } catch (e) {
    await conn.rollback().catch(() => {});
    throw e;
  } finally {
    conn.release();
  }
}

/** Make an earlier version active again. */
export async function activatePromptVersion(kind, id) {
  if (!PROMPT_KINDS[kind]) throw new PromptError(`unknown prompt: ${kind}`);
  const p = await getDb();
  const conn = await p.getConnection();
  try {
    await conn.beginTransaction();
    const [[row]] = await conn.query('SELECT id, version FROM prompt_versions WHERE id = ? AND kind = ?', [id, kind]);
    if (!row) throw new PromptError(`no version ${id} of ${kind}`);
    await conn.execute('UPDATE prompt_versions SET active = (id = ?) WHERE kind = ?', [id, kind]);
    await conn.commit();
    cache = null;
    return { id: row.id, kind, version: row.version };
  } catch (e) {
    await conn.rollback().catch(() => {});
    throw e;
  } finally {
    conn.release();
  }
}
