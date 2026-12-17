// The jobs Indeed emails, with made-up mails built the way Indeed builds them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gzipSync } from 'node:zlib';
import { jobsInMail, jobsInMails } from '../src/sources/indeed-alerts.js';
import { ALL_SOURCES, isSourceOn, isSourceReady } from '../src/sources/index.js';

const link = (id, host = 'za.indeed.com') => `https://${host}/rc/clk/dl?jk=${id}&from=ja&tk=SECRET-TOKEN&alid=SECRET-TOKEN`;
const packed = (url) => `https://cts.indeed.com/v3/${gzipSync(JSON.stringify({ u: url, m: { accountId: 'SECRET-TOKEN' } })).toString('base64url')}/sIgNaTuRe`;

const alert = (age = '2 days ago') => `Indeed Job Alert
2 new node developer vacancies in Cape Town

Jobs 1-2 of 2 new jobs
See matching results on Indeed: https://za.indeed.com/jobs?q=node&alid=SECRET-TOKEN


Senior Software Engineer
Glasswing Health - Cape Town
R 45,000 - R 60,000 a month
Responsive employer
Easily apply
&lt;ul style="padding-left:20px;"&gt; &lt;li&gt;*Build scheduling software* with Node.js &amp; Vue.&lt;/li&gt;&lt;/ul&gt;
${age}
${link('00000000000000a1')}

Node.js Engineer | Juniper - Rail
Juniper - Rail - Remote
Just posted
${link('00000000000000a2')}


Do not share this email
Manage job alerts: https://subscriptions.indeed.com/?token=SECRET-TOKEN`;

const match = (lines, url = packed(link('00000000000000b1'))) => `Hi Sam,

It looks like your background could be a match for this role.

${lines.join('\n')}

View job: ${url}
Apply now: ${url}

Do you want to get more jobs like this?
No: ${packed('https://za.indeed.com/feedback')}`;

test('an alert: every job with its place, its line of text and its pay', () => {
  assert.deepEqual(jobsInMail({ text: alert() }), [
    {
      id: '00000000000000a1', url: 'https://za.indeed.com/viewjob?jk=00000000000000a1', title: 'Senior Software Engineer', company: 'Glasswing Health',
      location: 'Cape Town, South Africa', description: 'Build scheduling software with Node.js & Vue.\nPay: R 45,000 - R 60,000 a month', daysAgo: 2,
    },
    {
      id: '00000000000000a2', url: 'https://za.indeed.com/viewjob?jk=00000000000000a2', title: 'Node.js Engineer | Juniper - Rail', company: 'Juniper - Rail',
      location: 'Remote, South Africa', description: '', daysAgo: 0,
    },
  ]);
});

test('a match: the job is read out of its link, without opening it', () => {
  const [job] = jobsInMail({ text: match(['Principal Engineer', 'Glasswing Health', 'South Africa', 'Salary: R 900,000 - R 1,100,000 a year', 'Job type: Contract']) });
  assert.deepEqual([job.id, job.url, job.title, job.company, job.location], ['00000000000000b1', 'https://za.indeed.com/viewjob?jk=00000000000000b1', 'Principal Engineer', 'Glasswing Health', 'South Africa']);
  assert.equal(job.description, 'Job type: Contract\nPay: R 900,000 - R 1,100,000 a year');
  const [noPlace] = jobsInMail({ text: match(['Principal Engineer', 'Glasswing Health', 'Job type: Contract']) });
  assert.deepEqual([noPlace.location, noPlace.description], ['South Africa', 'Job type: Contract']);
});

test('a link that leads somewhere else, or that can\'t be read, is no job', () => {
  const lines = ['Principal Engineer', 'Glasswing Health', 'South Africa'];
  for (const url of [packed(link('00000000000000b1', 'indeed.com.example.org')), packed('not a link'), 'https://cts.indeed.com/v3/H4sInonsense/x', 'https://cts.indeed.com/', link('tooshort')]) {
    assert.deepEqual(jobsInMail({ text: match(lines, url) }), [], url.slice(0, 60));
  }
  for (const mail of [{}, { text: '' }, { text: 'Your profile was viewed.\n\nSee who: https://za.indeed.com/viewers' }]) assert.deepEqual(jobsInMail(mail), []);
});

test('a job that several mails have counts once, from the day it was posted, and the sign-in tokens stay out', () => {
  const jobs = jobsInMails([
    { text: alert('5 days ago'), date: new Date('2026-12-12T08:00:00Z') },
    { text: alert('2 days ago'), date: new Date('2026-12-09T08:00:00Z') },
    { text: match(['Principal Engineer', 'Glasswing Health', 'South Africa']), date: new Date('2026-12-10T08:00:00Z') },
  ]);
  assert.deepEqual(jobs.map((j) => [j.externalId.slice(-2), j.postedAt.toISOString().slice(0, 10)]), [['a1', '2026-12-07'], ['a2', '2026-12-09'], ['b1', '2026-12-10']]);
  assert.equal(jobs[0].seenAt.toISOString().slice(0, 10), '2026-12-12', 'it was there when the last email was sent');
  assert.ok(jobs.every((j) => j.source === 'indeed_alerts'));
  assert.ok(!JSON.stringify(jobs).includes('SECRET-TOKEN'));
});

test('the source is on, and waits for a Gmail login', () => {
  const source = ALL_SOURCES.find((s) => s.name === 'indeed_alerts');
  const before = [process.env.GMAIL_USER, process.env.GMAIL_APP_PASSWORD];
  try {
    delete process.env.GMAIL_USER;
    assert.deepEqual([isSourceOn(new Map(), 'indeed_alerts'), isSourceReady(source), source.needs], [true, false, 'your Gmail in .env']);
    Object.assign(process.env, { GMAIL_USER: 'sam@example.com', GMAIL_APP_PASSWORD: 'x' });
    assert.equal(isSourceReady(source), true);
  } finally {
    ['GMAIL_USER', 'GMAIL_APP_PASSWORD'].forEach((n, i) => { if (before[i] === undefined) delete process.env[n]; else process.env[n] = before[i]; });
  }
});
