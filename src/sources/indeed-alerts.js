// The jobs Indeed emails you, read in your own Gmail: your job alerts, and the matches employers have it
// send. Indeed has no public job search for software and turns programs away from its site, so this only
// reads the mail it sent you and never opens a link in it. A mail has a line or two of the posting, so these
// jobs get a quick score, and a full one once you have pasted the posting's text.
import { gunzipSync } from 'node:zlib';
import { mailsFrom } from '../gmail.js';
import { decodeEntities, stripHtmlInline } from '../http.js';

const SENDERS = ['donotreply@jobalert.indeed.com', 'donotreply@match.indeed.com'];
const DAYS_BACK = 7;

const ID_RE = /[?&]jk=([0-9a-f]{16})\b/;
const HOST_RE = /^(?:[a-z]{2,3}\.)?indeed\.com$/;
const PAY_RE = /^(?:salary:|pay:|up to |from )?\s*(?:[A-Z]{0,3}[$€£₹]|[A-Z][A-Za-z]{0,2}\.?\s?)\d[\d,.]*.*\b(?:an?|per) (?:hour|day|week|month|year)$/i;
const AGE_RE = /^(?:just posted|today|(\d+)\+? days? ago)$/i;
const NOTE_RE = /^(?:easily apply|responsive employer|urgently hiring|hiring multiple candidates|new|sponsored)$/i;

// A list in the posting comes as escaped HTML, and what was bold has stars around it.
const plain = (s) => stripHtmlInline(decodeEntities(s)).replace(/\*/g, '').replace(/^\s*•\s*/, '').trim();
const linesOf = (part) => part.split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
const partsOf = (text) => String(text || '').replace(/\r/g, '').split(/\n\s*\n/);

/** The address a link leads to. A match's link has it packed inside, so it can be read without opening it. */
function targetOf(link) {
  try {
    const url = new URL(link);
    if (url.hostname !== 'cts.indeed.com') return url;
    const packed = url.pathname.split('/').find((p) => p.startsWith('H4sI')); // how gzip starts in base64
    return new URL(JSON.parse(gunzipSync(Buffer.from(packed, 'base64url'), { maxOutputLength: 50_000 })).u);
  } catch {
    return null;
  }
}

/** { id, url, country } of the job a link is for, or null. The links carry sign-in tokens: only the job's number is kept. */
function jobAt(link) {
  const url = targetOf(link);
  const id = url && HOST_RE.test(url.hostname) && ID_RE.exec(url.search)?.[1];
  if (!id) return null;
  const code = /^([a-z]{2})\./.exec(url.hostname)?.[1]?.toUpperCase();
  const country = code ? new Intl.DisplayNames('en', { type: 'region', fallback: 'none' }).of(code === 'UK' ? 'GB' : code) : null;
  return { id, url: `https://${url.hostname}/viewjob?jk=${id}`, country: country ?? null };
}

/** "Cape Town" in a mail of za.indeed.com is "Cape Town, South Africa". */
const placeIn = (place, country) => (!place ? country : !country || place.toLowerCase().includes(country.toLowerCase()) ? place : `${place}, ${country}`);

/** The jobs in one mail: [{ id, url, title, company, location, description, daysAgo }]. */
export function jobsInMail({ text }) {
  const parts = partsOf(text);
  const jobs = new Map();
  const add = (link, title, company, place, rest) => {
    const job = jobAt(link);
    if (!job || !title || !company || jobs.has(job.id)) return;
    const age = rest.map((l) => AGE_RE.exec(l)).find(Boolean);
    const pay = rest.find((l) => PAY_RE.test(l))?.replace(/^(?:salary|pay):\s*/i, '');
    const said = rest.filter((l) => !AGE_RE.test(l) && !NOTE_RE.test(l) && !PAY_RE.test(l));
    jobs.set(job.id, {
      id: job.id, url: job.url, title, company, location: placeIn(place, job.country),
      description: [...said.map(plain), pay && `Pay: ${pay}`].filter(Boolean).join('\n'), daysAgo: Number(age?.[1] ?? 0),
    });
  };
  parts.forEach((part, i) => {
    const lines = linesOf(part);
    // A match is one job: its title, company and place, then "View job:" with the link on its own.
    const view = /^View job:\s*(https:\S+)/.exec(lines[0] ?? '')?.[1];
    if (view) {
      const [title, company, ...rest] = linesOf(parts[i - 1] ?? '');
      const hasPlace = rest.length && !/^[\w ]{3,20}:/.test(rest[0]);
      add(view, title, company, hasPlace ? rest[0] : null, hasPlace ? rest.slice(1) : rest);
      return;
    }
    // An alert has each job in a part of its own: the title, "Company - Place", and the link last.
    const at = lines.findIndex((l) => /^https:\S+$/.test(l) && ID_RE.test(l));
    if (at < 2) return;
    const dash = lines[1].lastIndexOf(' - ');
    add(lines[at], lines[0], dash < 0 ? lines[1] : lines[1].slice(0, dash), dash < 0 ? null : lines[1].slice(dash + 3), lines.slice(2, at));
  });
  return [...jobs.values()];
}

/** The jobs in some mails ([{ text, date }]), each once, as a source returns them. */
export function jobsInMails(mails) {
  const jobs = new Map();
  // Oldest first: the first mail that had a job is closest to when it was posted.
  for (const mail of [...mails].sort((a, b) => new Date(a.date) - new Date(b.date))) {
    for (const j of jobsInMail(mail)) {
      if (jobs.has(j.id)) {
        jobs.get(j.id).seenAt = mail.date ?? null;
        continue;
      }
      jobs.set(j.id, {
        source: 'indeed_alerts',
        externalId: j.id,
        title: j.title,
        company: j.company,
        location: j.location || 'Unknown',
        url: j.url,
        tags: [],
        description: j.description,
        postedAt: mail.date ? new Date(new Date(mail.date).getTime() - j.daysAgo * 24 * 3600 * 1000) : null,
        seenAt: mail.date ?? null, // it was there then; whether it still is, the email can't say
      });
    }
  }
  return [...jobs.values()];
}

export async function fetchIndeedAlerts() {
  const mails = await mailsFrom(SENDERS, DAYS_BACK);
  if (!mails.length) return { jobs: [], idle: `no jobs from Indeed in your mail of the last ${DAYS_BACK} days` };
  const jobs = jobsInMails(mails);
  if (!jobs.length) throw new Error(`no job could be read from ${mails.length} email(s) of Indeed: they may have changed how they look`);
  return { jobs };
}
