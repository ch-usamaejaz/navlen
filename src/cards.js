// A job the way the map and the list show it: the company and its logo, the score, where it stands and
// what the sponsor lists say. The map has every match that waits for you and everything you applied to;
// the list finds any job the runs have scored.
import { getDb, freshJobSql, newJobSql, NOT_GONE_SQL, NOT_HIDDEN_SQL } from './db.js';
import { loadSettings } from './settings.js';
import { loadProfile } from './candidate.js';
import { analysisFilterSql } from './analysis.js';
import { placesOf } from './countries.js';
import { logosOf } from './logos.js';
import { payOf } from './salary.js';
import { answersFor, sponsorsOf } from './sponsors.js';
import { companiesOf, companyFilterSql } from './employers.js';
import { postingsOf } from './postings.js';
import { resumeText } from './kit.js';
import { loadResume } from './profiles.js';
import { asksFor, skillCalled, skillsToLearn } from './skills.js';
import { readsLinkedInPages } from './sources/index.js';
import { isLinkedInJob } from './sources/linkedin.js';

/** The timeline event for an application the run wrote on its own (see src/autopilot.js). */
export const AUTO_KIT_EVENT = 'kit:auto';

/** The map's districts, in the order of the route. */
export const PIPELINE_COLUMNS = [
  { key: 'found', label: 'Found' },
  { key: 'ready', label: 'Ready' },
  { key: 'applied', label: 'Applied' },
  { key: 'interviewing', label: 'Interviewing' },
  { key: 'offer', label: 'Offer' },
  { key: 'closed', label: 'Closed' },
];

// The most the map and the list are sent. The district's total and the list's count say how many there are.
const FOUND_LIMIT = 500;
const CLOSED_LIMIT = 40;
const LIST_LIMIT = 500;

/** The district for a job, or null when it isn't on the map (skipped). */
export function pipelineColumn(status, hasKit) {
  if (status === 'new' || status === 'interested') return hasKit ? 'ready' : 'found';
  if (status === 'rejected_by_employer' || status === 'no_answer') return 'closed';
  if (status === 'applied' || status === 'interviewing' || status === 'offer') return status;
  return null;
}

const REMOTE = placesOf('Remote').map((w) => w.toLowerCase());
const REMOTE_SQL = `(${[...REMOTE.map((w) => `j.location LIKE '%${w}%'`), "j.work_mode = 'remote'"].join(' OR ')})`;
/** Whether a job is remote, as its location or its text has it. The line above asks the same in SQL. */
export const isRemoteJob = (location, workMode) => workMode === 'remote' || REMOTE.some((w) => (location || '').toLowerCase().includes(w));

const SCORE = 'COALESCE(s.pro_score, s.score)';
const COLS = `j.id, j.title, j.company, j.location, j.url, j.source, j.external_id, j.not_on_own_site, j.work_mode, j.visa_signal, j.application_status AS status,
  j.status_updated_at, j.follow_up_at, j.follow_up_note, j.first_seen_at, j.salary_min_usd, j.salary_max_usd, j.salary_currency,
  CHAR_LENGTH(COALESCE(j.description, '')) AS chars, (j.application_notes IS NOT NULL AND j.application_notes <> '') AS has_notes,
  ${SCORE} AS score, s.stage, s.visa_outlook, DATE_FORMAT(s.run_date, '%Y-%m-%d') AS run_date,
  (SELECT COUNT(*) FROM job_contacts c WHERE c.job_id = j.id) AS contacts,
  (k.job_id IS NOT NULL) AS has_kit, k.tailored_at AS kit_tailored_at,
  EXISTS (SELECT 1 FROM application_events e WHERE e.job_id = j.id AND e.event_type = '${AUTO_KIT_EVENT}') AS auto_kit`;
const FROM = 'FROM jobs j LEFT JOIN scored_jobs s ON s.job_id = j.id LEFT JOIN application_kits k ON k.job_id = j.id';

/** Which jobs each part of the map has, as conditions on the tables above. */
function onTheMap(settings) {
  const fresh = `(j.application_status <> 'new' OR ${freshJobSql(settings['run.expireAfterDays'])})`;
  const waiting = `j.application_status IN ('new','interested') AND j.filter_status <> 'rejected' AND ${fresh} AND ${NOT_HIDDEN_SQL}`;
  return {
    // Fully scored matches while they are fresh and still there, and the jobs you marked interested.
    found: `k.job_id IS NULL AND ${waiting}
      AND (j.application_status = 'interested' OR (${NOT_GONE_SQL} AND s.stage = 'full' AND ${SCORE} >= ${Number(settings['run.matchScore'])}))`,
    ready: `k.job_id IS NOT NULL AND ${waiting}`,
    out: "j.application_status IN ('applied','interviewing','offer')",
    closed: "j.application_status IN ('rejected_by_employer','no_answer')",
  };
}

/** From this quick score on, a job is worth copying its text for. A title alone gets 70 at most. */
const WORTH_PASTING = 70;

/**
 * Jobs that sound right from a first look but came without enough text for a full score, like those from
 * LinkedIn's alerts: you paste the posting's text on the job's page.
 */
async function withoutTextSql(settings) {
  // With LinkedIn search switched on, the next run reads its postings itself.
  const others = (await readsLinkedInPages()) ? "AND j.source NOT IN ('linkedin', 'linkedin_alerts')" : '';
  return `s.stage = 'quick' AND s.quick_score >= ${Math.max(WORTH_PASTING, Number(settings['quick.minScoreForFull']))} AND j.application_status = 'new' AND j.filter_status <> 'rejected'
    AND CHAR_LENGTH(COALESCE(j.description, '')) < ${Number(settings['run.minDescriptionChars'])} AND ${newJobSql(settings['run.maxJobAgeDays'])}
    AND ${NOT_GONE_SQL} AND ${NOT_HIDDEN_SQL} ${others}`;
}

async function count(where) {
  const p = await getDb();
  const [[row]] = await p.query(`SELECT COUNT(*) AS n ${FROM} WHERE ${where}`);
  return Number(row.n);
}
export const countWithoutText = async (settings) => count(await withoutTextSql(settings));

/** Rows as cards, with what isn't in the row: the sponsor lists' answers, whether the job is still there, and the logos. */
async function toCards(rows, settings) {
  const names = rows.map((r) => r.company);
  const [sponsors, postings, logos, readsLinkedIn, companies] = await Promise.all([
    sponsorsOf(rows.map((r) => r.id)), postingsOf(rows), logosOf(names), readsLinkedInPages(), companiesOf(names),
  ]);
  return rows.map((r) => {
    const { state, short, url } = postings.get(r.id);
    const answers = answersFor(sponsors.get(r.id), { visaOutlook: r.visa_outlook, visaSignal: r.visa_signal });
    return {
      id: r.id, title: r.title, company: r.company, location: r.location, url, source: r.source, logo: logos.get(r.company) ?? null,
      workMode: r.work_mode, isRemote: isRemoteJob(r.location, r.work_mode),
      pay: payOf(r), visaSignal: r.visa_signal, visaOutlook: r.visa_outlook, sponsors: answers, isListed: answers.some((a) => a.found !== 'none'),
      posting: { state, short },
      hiresHere: companies.get(r.company)?.hires ?? null,
      status: r.status, column: pipelineColumn(r.status, !!r.has_kit), statusUpdatedAt: r.status_updated_at,
      followUpAt: r.follow_up_at, followUpNote: r.follow_up_note, firstSeenAt: r.first_seen_at, runDate: r.run_date,
      score: r.score == null ? null : Number(r.score), stage: r.stage,
      needsText: r.stage !== 'full' && r.chars < settings['run.minDescriptionChars'] && !(readsLinkedIn && isLinkedInJob(r)),
      hasNotes: !!r.has_notes, contacts: Number(r.contacts), hasKit: !!r.has_kit, kitTailoredAt: r.kit_tailored_at, autoKit: !!r.auto_kit,
    };
  });
}

/** The jobs that wait for you on the map, the ones that are ready to send first: their ids. */
export async function waitingJobIds(settings) {
  const p = await getDb();
  const where = onTheMap(settings);
  const [rows] = await p.query(`SELECT j.id, k.job_id IS NOT NULL AS has_kit, ${SCORE} AS score ${FROM} WHERE (${where.ready}) OR (${where.found}) ORDER BY has_kit DESC, score DESC`);
  return rows.map((r) => r.id);
}

const mapSql = (settings) => `(${Object.values(onTheMap(settings)).map((part) => `(${part})`).join(' OR ')})`;

/** What some jobs ask for, as src/skills.js reads it. */
async function textsOf(where, params = []) {
  const p = await getDb();
  const [rows] = await p.query(`SELECT j.id, j.title, j.company, j.description, COALESCE(s.pro_analysis, s.analysis) AS analysis ${FROM} WHERE ${where}`, params);
  return rows.map(({ analysis, ...job }) => {
    const { missingSkills } = (typeof analysis === 'string' ? JSON.parse(analysis) : analysis) ?? {};
    return { ...job, missing: Array.isArray(missingSkills) ? missingSkills : [] };
  });
}

/** The skills the jobs on the map ask for and your resumes don't have: { of, skills }, see skillsToLearn(). */
export async function learnNext(settings) {
  const [jobs, { avoidStacks }, resumes] = await Promise.all([
    textsOf(mapSql(settings)), loadProfile(), Promise.all(['default', 'fullstack', 'frontend', 'backend'].map((p) => loadResume(p).catch(() => null))),
  ]);
  // Without a resume every skill would look new.
  const resume = [...new Set(resumes)].filter(Boolean).map(resumeText).join('\n');
  return { of: jobs.length, skills: resume ? skillsToLearn(jobs, { resume, avoid: avoidStacks }).slice(0, 8) : [] };
}

/** The map: { columns: [{ key, label, total }], cards, withoutText }, the last one a number. */
export async function listPipeline(settings) {
  const p = await getDb();
  const where = onTheMap(settings);
  const query = async (part, order, limit = null) => (await p.query(`SELECT ${COLS} ${FROM} WHERE ${where[part]} ORDER BY ${order}${limit ? ` LIMIT ${limit}` : ''}`))[0];
  const [found, ready, out, closed, foundTotal, closedTotal, withoutText] = await Promise.all([
    query('found', "(j.application_status = 'interested') DESC, score DESC, j.first_seen_at DESC", FOUND_LIMIT),
    query('ready', `(${NOT_GONE_SQL}) DESC, score DESC, k.updated_at DESC`),
    query('out', '(j.follow_up_at IS NULL), j.follow_up_at, j.status_updated_at DESC'),
    query('closed', 'j.status_updated_at DESC', CLOSED_LIMIT),
    count(where.found), count(where.closed), countWithoutText(settings),
  ]);
  const cards = await toCards([...found, ...ready, ...out, ...closed], settings);
  const totals = { ...Object.fromEntries(Object.entries(Object.groupBy(cards, (c) => c.column)).map(([k, some]) => [k, some.length])), found: foundTotal, closed: closedTotal };
  return { columns: PIPELINE_COLUMNS.map((c) => ({ ...c, total: totals[c.key] ?? 0 })), cards, withoutText };
}

const STATUSES = new Set(['new', 'interested', 'applied', 'skipped', 'rejected_by_employer', 'no_answer', 'interviewing', 'offer']);

/**
 * The list: { total, jobs } for { status, q, country, minScore, run, posting, visa, location, seniority, maxMissing, skill }.
 * Status is one of a job's own, "map" for what's on the map, "active" for everything you could still apply
 * to, "text" for the jobs that need their posting's text, or "all". Best first.
 */
export async function listJobs(query = {}) {
  const settings = await loadSettings();
  const { status = 'all' } = query;
  const q = String(query.q ?? '').trim();
  const params = [];
  const where = [];
  if (status === 'map') where.push(mapSql(settings));
  else {
    where.push('s.job_id IS NOT NULL', "j.filter_status <> 'rejected'", NOT_HIDDEN_SQL);
    if (status === 'text') where.push(await withoutTextSql(settings));
    else if (status === 'active') where.push(`j.application_status IN ('new','interested','interviewing') AND (j.application_status <> 'new' OR ${freshJobSql(settings['run.expireAfterDays'])})`);
    else if (STATUSES.has(status)) { where.push('j.application_status = ?'); params.push(status); }
  }
  if (q) {
    const like = `%${q.replace(/[\\%_]/g, '\\$&')}%`;
    const has = (col) => `${col} COLLATE utf8mb4_0900_ai_ci LIKE ?`; // which takes ø for o, too
    where.push(`(${has('j.title')} OR ${has('j.company')} OR ${has('j.location')} OR JSON_SEARCH(j.tags, "one", ?) IS NOT NULL)`);
    params.push(like, like, like, like);
  }
  if (query.country === 'Remote') where.push(REMOTE_SQL);
  else if (query.country) {
    const { homeCountry, homeCountryCities } = await loadProfile();
    const places = [...placesOf(query.country), ...(query.country === homeCountry ? homeCountryCities : [])];
    where.push(`(${places.map(() => 'j.location LIKE ?').join(' OR ')})`);
    params.push(...places.map((place) => `%${place}%`));
  }
  const company = companyFilterSql(query.company, REMOTE_SQL);
  if (company) where.push(company);
  if (Number(query.minScore) > 0) { where.push(`COALESCE(${SCORE}, 0) >= ?`); params.push(Number(query.minScore)); }
  if (/^\d{4}-\d{2}-\d{2}$/.test(query.run ?? '') && !Number.isNaN(Date.parse(query.run))) { where.push('s.run_date = ?'); params.push(query.run); }
  if (['open', 'doubt', 'gone'].includes(query.posting)) { where.push('j.posting_state = ?'); params.push(query.posting); }
  where.push(...analysisFilterSql(query, params));
  if (query.skill) {
    const skill = skillCalled(query.skill);
    const ids = skill ? (await textsOf(where.join(' AND '), params)).filter((job) => asksFor(skill, job)).map((job) => job.id) : [];
    where.push('j.id IN (?)');
    params.push([0, ...ids]);
  }

  // One company can't fill a long list. On the map, and when you look for one, you see all of its jobs.
  const perCompany = status === 'map' || q ? null : settings['run.maxPerCompany'];
  const p = await getDb();
  const [rows] = await p.query(
    `SELECT *, COUNT(*) OVER () AS total FROM (
       SELECT ${COLS}, ROW_NUMBER() OVER (
         PARTITION BY COALESCE(NULLIF(LOWER(TRIM(j.company)), ''), CONCAT('_solo_', j.id))
         ORDER BY (s.stage = 'full') DESC, ${SCORE} DESC, j.first_seen_at DESC) AS place
       ${FROM} WHERE ${where.join(' AND ')}
     ) found ${perCompany ? 'WHERE place <= ?' : ''}
     ORDER BY (stage = 'full') DESC, score DESC, first_seen_at DESC LIMIT ${LIST_LIMIT}`,
    perCompany ? [...params, perCompany] : params
  );
  return { total: Number(rows[0]?.total ?? 0), jobs: await toCards(rows, settings) };
}
