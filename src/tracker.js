// The application tracker: follow-up reminders, contacts and activity.
import { NOT_GONE_SQL, addApplicationEvent, getDb, getLastInboxSync } from './db.js';
import { AUTO_KIT_EVENT } from './cards.js';
import { logosOf } from './logos.js';
import { loadSettings } from './settings.js';
import { setSkipReason } from './skips.js';

export class TrackerError extends Error {}

// Statuses whose follow-up reminders count as due: all but skipped.
const FOLLOW_UP_STATUSES = ['new', 'interested', 'applied', 'interviewing', 'offer', 'rejected_by_employer', 'no_answer'];
const CLOSED = new Set(['offer', 'rejected_by_employer', 'no_answer', 'skipped', 'new']);
export const AUTO_FOLLOW_UP_NOTE = 'No reply yet? Send a short follow-up.';

/**
 * What a status change does to the follow-up reminder:
 * - applied: sets one N days out, unless one is already set;
 * - interviewing: the employer replied, so clears the automatic "no reply yet" reminder
 *   (a reminder you set yourself stays); so does going back to interested, e.g. an undo;
 * - offer, rejection, no answer, skipped or back to new: clears any reminder.
 * Returns { followUpAt: Date|null, followUpNote } to write, or null to leave it alone.
 */
export function followUpForStatus(status, { current = null, currentNote = null, now = new Date(), days = 7 } = {}) {
  const clear = { followUpAt: null, followUpNote: null };
  if (CLOSED.has(status)) return current ? clear : null;
  if (status === 'interviewing' || status === 'interested') return current && currentNote === AUTO_FOLLOW_UP_NOTE ? clear : null;
  if (status === 'applied' && !current && days > 0) {
    const at = new Date(now);
    at.setDate(at.getDate() + days);
    at.setHours(0, 0, 0, 0);
    return { followUpAt: at, followUpNote: AUTO_FOLLOW_UP_NOTE };
  }
  return null;
}

/** Apply followUpForStatus to jobs whose status just changed. */
export async function applyStatusFollowUp(jobIds, status, { days } = {}) {
  const ids = [].concat(jobIds).map(Number).filter(Number.isFinite);
  if (!ids.length) return;
  days ??= (await loadSettings())['tracker.followUpDays'];
  const p = await getDb();
  const [rows] = await p.query(
    `SELECT id, follow_up_at, follow_up_note FROM jobs WHERE id IN (${ids.map(() => '?').join(',')})`, ids
  );
  for (const r of rows) {
    const change = followUpForStatus(status, { current: r.follow_up_at, currentNote: r.follow_up_note, days });
    if (change) {
      await p.execute('UPDATE jobs SET follow_up_at = ?, follow_up_note = ? WHERE id = ?', [change.followUpAt, change.followUpNote, r.id]);
    }
  }
}

/** Move a job to another status, with a line in its history and the reminder that comes with it. The one it has already changes nothing. */
export async function changeStatus(id, status, note) {
  const p = await getDb();
  const [{ affectedRows }] = await p.execute('UPDATE jobs SET application_status = ?, skip_reason = NULL, status_updated_at = NOW() WHERE id = ? AND application_status <> ?', [status, id, status]);
  if (!affectedRows) return;
  await addApplicationEvent(id, `status:${status}`, note, null);
  await applyStatusFollowUp(id, status);
}

// What the history says when Navlen skips a job by itself, and when it brings one back. The dashboard knows the first one.
const CLOSED_NOTE = 'They took the posting down';
const REOPENED_NOTE = 'The posting is up again';

/**
 * The status a job gets because its posting closed or is up again, or null to leave it alone. A closed one is
 * skipped once: when you bring it back, it stays. Only what Navlen skipped comes back by itself.
 *   status, isGone, goneAt   the job, whether its posting is gone, and since when
 *   skippedAt                when Navlen last skipped it for that
 *   lastNote, before         the note of its last change of status, and the change before that: "status:interested"
 */
export function statusForPosting({ status, isGone, goneAt = null, skippedAt = null, lastNote = null, before = null }) {
  if (isGone) return status === 'skipped' || (skippedAt && (!goneAt || skippedAt >= goneAt)) ? null : 'skipped';
  if (status !== 'skipped' || lastNote !== CLOSED_NOTE) return null;
  return before === 'status:interested' ? 'interested' : 'new';
}

/**
 * Skip the jobs that waited for you, with an application written or marked interested, and closed. Bring those
 * back that are up again. Returns { skipped, back }, the companies' names.
 */
export async function skipClosed() {
  const p = await getDb();
  const changes = (what, offset) => `(SELECT e.${what} FROM application_events e WHERE e.job_id = j.id AND e.event_type LIKE 'status:%' ORDER BY e.id DESC LIMIT 1 OFFSET ${offset})`;
  const [rows] = await p.query(
    `SELECT j.id, j.company, j.application_status AS status, COALESCE(j.posting_state, '') = 'gone' AS isGone,
            (SELECT MAX(jp.gone_at) FROM job_postings jp WHERE jp.job_id = j.id) AS goneAt,
            (SELECT MAX(e.occurred_at) FROM application_events e WHERE e.job_id = j.id AND e.event_type = 'status:skipped' AND e.notes = ?) AS skippedAt,
            ${changes('notes', 0)} AS lastNote, ${changes('event_type', 1)} AS \`before\`
     FROM jobs j
     WHERE (j.posting_state = 'gone' AND (j.application_status = 'interested'
              OR (j.application_status = 'new' AND EXISTS (SELECT 1 FROM application_kits k WHERE k.job_id = j.id))))
        OR (j.application_status = 'skipped' AND j.skip_reason = 'closed' AND ${NOT_GONE_SQL})`,
    [CLOSED_NOTE]
  );
  const out = { skipped: [], back: [] };
  for (const row of rows) {
    const status = statusForPosting({ ...row, isGone: !!row.isGone });
    if (!status) continue;
    await changeStatus(row.id, status, status === 'skipped' ? CLOSED_NOTE : REOPENED_NOTE);
    if (status === 'skipped') await setSkipReason(row.id, 'closed');
    out[status === 'skipped' ? 'skipped' : 'back'].push(row.company ?? 'a job');
  }
  return out;
}

/** A date from the dashboard: YYYY-MM-DD for the whole day, which is kept as midnight, an ISO string with a time, or empty to clear. */
export function parseFollowUpAt(raw) {
  if (raw == null || raw === '') return null;
  const s = String(raw).trim();
  const [, day, time] = /^(\d{4}-\d{2}-\d{2})(T\d{2}:\d{2}.*)?$/.exec(s) ?? [];
  const isDay = day && new Date(`${day}T00:00:00Z`); // an impossible one, like 31 February, rolls over or is no date
  const d = new Date(time ? s : `${day}T00:00:00`);
  if (!day || Number.isNaN(isDay.getTime()) || isDay.toISOString().slice(0, 10) !== day || Number.isNaN(d.getTime())) throw new TrackerError(`not a date: ${s}`);
  const year = d.getFullYear();
  if (year < 2000 || year > 2100) throw new TrackerError(`date out of range: ${s}`);
  return d;
}

/** Applications whose follow-up is due by the end of today (local time) or overdue. */
export async function dueFollowUps(now = new Date()) {
  const endOfDay = new Date(now);
  endOfDay.setHours(23, 59, 59, 999);
  const p = await getDb();
  const [rows] = await p.query(
    `SELECT j.id, j.title, j.company, j.url, j.application_status AS status, j.follow_up_at, j.follow_up_note
     FROM jobs j
     WHERE j.follow_up_at IS NOT NULL AND j.follow_up_at <= ?
       AND j.application_status IN (${FOLLOW_UP_STATUSES.map(() => '?').join(',')})
     ORDER BY j.follow_up_at`,
    [endOfDay, ...FOLLOW_UP_STATUSES]
  );
  return rows.map((r) => ({
    id: r.id, title: r.title, company: r.company, url: r.url, status: r.status,
    followUpAt: r.follow_up_at, followUpNote: r.follow_up_note,
    overdue: new Date(r.follow_up_at) < new Date(now.getFullYear(), now.getMonth(), now.getDate()),
  }));
}

export async function setFollowUp(jobId, followUpAt, followUpNote) {
  const p = await getDb();
  await p.execute('UPDATE jobs SET follow_up_at = ?, follow_up_note = ? WHERE id = ?', [
    followUpAt, followUpAt ? (String(followUpNote ?? '').trim().slice(0, 500) || null) : null, jobId,
  ]);
}

/** A posting's text as you pasted it, for a job that came without one. */
export function cleanPosting(raw) {
  const text = String(raw ?? '').replace(/\r\n?/g, '\n').replace(/[^\S\n]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  if (text.length < 200) throw new TrackerError('the text is too short. Paste the whole posting.');
  return text.slice(0, 20_000);
}

// --- contacts --------------------------------------------------------------------------------

export function cleanContact(input) {
  const s = (v, max) => String(v ?? '').trim().slice(0, max) || null;
  const name = s(input?.name, 160);
  if (!name) throw new TrackerError('a contact needs a name');
  const email = s(input?.email, 255);
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new TrackerError(`not an email address: ${email}`);
  let url = s(input?.url, 500);
  if (url && !/^https?:\/\//i.test(url)) url = `https://${url}`;
  return { name, role: s(input?.role, 160), email, url, notes: s(input?.notes, 2000) };
}

const contactRow = (r) => ({ id: r.id, jobId: r.job_id, name: r.name, role: r.role, email: r.email, url: r.url, notes: r.notes, createdAt: r.created_at });

export async function listContacts(jobId) {
  const p = await getDb();
  const [rows] = await p.query('SELECT * FROM job_contacts WHERE job_id = ? ORDER BY created_at', [jobId]);
  return rows.map(contactRow);
}

export async function addContact(jobId, input) {
  const c = cleanContact(input);
  const p = await getDb();
  const [r] = await p.execute(
    'INSERT INTO job_contacts (job_id, name, role, email, url, notes) VALUES (?, ?, ?, ?, ?, ?)',
    [jobId, c.name, c.role, c.email, c.url, c.notes]
  );
  const [rows] = await p.query('SELECT * FROM job_contacts WHERE id = ?', [r.insertId]);
  return contactRow(rows[0]);
}

export async function updateContact(id, input) {
  const c = cleanContact(input);
  const p = await getDb();
  const [r] = await p.execute(
    'UPDATE job_contacts SET name = ?, role = ?, email = ?, url = ?, notes = ? WHERE id = ?',
    [c.name, c.role, c.email, c.url, c.notes, id]
  );
  if (!r.affectedRows) throw new TrackerError(`no contact ${id}`);
  const [rows] = await p.query('SELECT * FROM job_contacts WHERE id = ?', [id]);
  return contactRow(rows[0]);
}

export async function deleteContact(id) {
  const p = await getDb();
  await p.execute('DELETE FROM job_contacts WHERE id = ?', [id]);
}

/** Kits the autopilot built during a run that are still waiting for you, best first. */
export async function autoKitsForRun(runId) {
  const p = await getDb();
  const [rows] = await p.query(
    `SELECT j.id, j.title, j.company, j.location, j.url, j.source, j.external_id, j.not_on_own_site, j.work_mode,
            j.salary_min_usd, j.salary_max_usd, j.salary_currency, COALESCE(s.pro_score, s.score) AS score
     FROM jobs j
     LEFT JOIN scored_jobs s ON s.job_id = j.id
     WHERE j.application_status IN ('new','interested') AND ${NOT_GONE_SQL}
       AND j.id IN (
         SELECT e.job_id FROM application_events e JOIN pipeline_runs r ON r.id = ?
         WHERE e.event_type = ? AND e.occurred_at >= r.started_at AND e.occurred_at <= COALESCE(r.finished_at, NOW()))
     ORDER BY score DESC`,
    [runId, AUTO_KIT_EVENT]
  );
  return rows.map((r) => ({ ...r, score: r.score == null ? null : Number(r.score) }));
}

// --- activity -------------------------------------------------------------------------------

/** What Navlen and you did lately, newest first: runs, job events, and the last Gmail check. */
export async function listActivity({ days = 14, limit = 60 } = {}) {
  const p = await getDb();
  const [runs] = await p.query(
    `SELECT id, \`trigger\`, status, started_at, finished_at, fetched, inserted, kept, quick_scored,
            flash_scored, pro_scored, kits_built, error_message
     FROM pipeline_runs WHERE started_at >= NOW() - INTERVAL ? DAY
     ORDER BY started_at DESC LIMIT 30`,
    [days]
  );
  const [events] = await p.query(
    `SELECT e.id, e.job_id, e.event_type, e.occurred_at, e.notes, (e.email_message_id IS NOT NULL) AS from_email,
            j.title, j.company
     FROM application_events e JOIN jobs j ON j.id = e.job_id
     WHERE e.occurred_at >= NOW() - INTERVAL ? DAY
     ORDER BY e.occurred_at DESC, e.id DESC LIMIT ?`,
    [days, limit]
  );
  const logos = await logosOf(events.map((e) => e.company));
  return {
    runs: runs.map((r) => ({
      id: r.id, trigger: r.trigger, status: r.status, startedAt: r.started_at, finishedAt: r.finished_at,
      counts: {
        fetched: r.fetched, inserted: r.inserted, kept: r.kept, quickScored: r.quick_scored,
        scored: r.flash_scored, proScored: r.pro_scored, kitsBuilt: r.kits_built,
      },
      error: r.error_message,
    })),
    events: events.map((e) => ({
      id: e.id, jobId: e.job_id, type: e.event_type, at: e.occurred_at, notes: e.notes,
      fromEmail: !!e.from_email, title: e.title, company: e.company, logo: logos.get(e.company) ?? null,
    })),
    lastInboxSync: await getLastInboxSync(),
  };
}
