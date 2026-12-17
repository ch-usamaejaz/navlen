// The job alerts LinkedIn emails you, read in your own Gmail. LinkedIn's user agreement forbids
// software that searches or copies its site (linkedin.js does, so it is off unless you switch it on).
// This only reads the mail it sent you and never opens a link in it; of its pictures, a run loads the
// companies' logos (src/logos.js). An alert names a job's title, company and place but not its text, so
// these jobs get a quick score, and a full one once you have pasted the posting's text.
import { mailsFrom } from '../gmail.js';
import { stripHtmlInline } from '../http.js';
import { logoIn } from './linkedin.js';

const SENDER = 'jobalerts-noreply@linkedin.com';
const DAYS_BACK = 7;

// What LinkedIn writes between a job's place and its link in the plain text.
const NOTE_RE = /^(this company is|actively|apply with|easy apply|be an early|promoted|fast growing|top applicant|your profile|\d+\+? (connection|school|company)|.{0,40}\balumn)|\/ (year|month|week|day|hour)$/i;
const oneLine = (s) => s.replace(/\s+/g, ' ').trim();

/**
 * The jobs an alert lists: [{ id, title, company, location, logo }]. Its links carry sign-in tokens, so
 * only each job's number is kept.
 */
export function jobsInAlert({ html, text }) {
  const jobs = new Map();
  const add = (id, title, company, location, logo = null) => {
    if (title && company && !jobs.has(id)) jobs.set(id, { id, title, company, location: location || null, logo });
  };
  // Each job is the company's logo, a link with nothing but the title in it, then a line with
  // "Company · Place (Remote)".
  const mail = String(html || '');
  let done = 0;
  for (const m of mail.matchAll(/<a\b[^>]*\/jobs\/view\/(\d+)[^>]*>([^<]+)<\/a>([\s\S]*?)<\/p>/gi)) {
    const line = stripHtmlInline(m[3]);
    const dot = line.lastIndexOf(' · ');
    add(m[1], stripHtmlInline(m[2]), dot < 0 ? line : line.slice(0, dot), dot < 0 ? null : line.slice(dot + 3), logoIn(mail.slice(done, m.index)));
    done = m.index + m[0].length;
  }
  if (jobs.size) return [...jobs.values()];
  // The plain text has the title, the company and the place on a line each, above the job's link.
  for (const part of String(text || '').split(/^-{20,}\s*$/m)) {
    const link = /^View job:.*\/jobs\/view\/(\d+)/m.exec(part);
    if (!link) continue;
    const lines = part.slice(0, link.index).split('\n').map(oneLine);
    while (lines.length && (!lines.at(-1) || NOTE_RE.test(lines.at(-1)))) lines.pop();
    add(link[1], ...lines.slice(-3));
  }
  return [...jobs.values()];
}

/** The jobs in some alerts ([{ html, text, date }]), each once, as a source returns them. */
export function jobsInAlerts(mails) {
  const jobs = new Map();
  // Oldest first: the first alert that had a job is closest to when it was posted.
  for (const mail of [...mails].sort((a, b) => new Date(a.date) - new Date(b.date))) {
    for (const j of jobsInAlert(mail)) {
      if (jobs.has(j.id)) {
        jobs.get(j.id).seenAt = mail.date ?? null;
        continue;
      }
      jobs.set(j.id, {
        source: 'linkedin_alerts',
        externalId: j.id,
        title: j.title,
        company: j.company,
        location: j.location || 'Unknown',
        url: `https://www.linkedin.com/jobs/view/${j.id}/`,
        tags: [],
        description: '',
        postedAt: mail.date ?? null,
        seenAt: mail.date ?? null, // it was there then; whether it still is, the email can't say
        logo: j.logo,
      });
    }
  }
  return [...jobs.values()];
}

export async function fetchLinkedInAlerts() {
  const mails = await mailsFrom([SENDER], DAYS_BACK);
  if (!mails.length) return { jobs: [], idle: `no job alerts from LinkedIn in the last ${DAYS_BACK} days` };
  const jobs = jobsInAlerts(mails);
  if (!jobs.length) throw new Error(`no job could be read from ${mails.length} alert email(s): LinkedIn may have changed how they look`);
  return { jobs };
}
