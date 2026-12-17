// LinkedIn's job alert emails, with a made-up one built the way LinkedIn builds them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { jobsInAlert, jobsInAlerts } from '../src/sources/linkedin-alerts.js';
import { ALL_SOURCES, isSourceOn, isSourceReady } from '../src/sources/index.js';
import { isLinkedInJob, parseCards } from '../src/sources/linkedin.js';
import { cleanPosting } from '../src/tracker.js';

const link = (id) => `https://www.linkedin.com/comm/jobs/view/${id}/?trackingId=abc%3D%3D&amp;otpToken=SECRET-TOKEN`;
const logo = (name) => `https://media.licdn.com/dms/image/v2/ABC/company-logo_100_100/0/1/${name}?e=1&amp;v=beta&amp;t=xyz`;
const STAND_IN = 'https://static.licdn.com/aero-v1/sc/h/abc';
const entry = (id, title, line, image = STAND_IN) => `
<tr><td width="48"><a href="${link(id)}" target="_blank"><img src="${image}" alt="Logo" width="48"></a></td>
<td valign="top"><a href="${link(id)}" target="_blank"><table><tbody><tr><td class="pb-0">
<a href="${link(id)}" target="_blank" style="color:#0a66c2"> ${title} </a></td></tr>
<tr><td><p class="text-xs">${line}</p></td></tr>
<tr><td><p class="text-xs">This company is actively hiring</p></td></tr></tbody></table></a></td></tr>`;

const html = `<html><body><h2>Your job alert for node engineer in Cape Town</h2><table>
${entry('4400000001', 'Senior Software Engineer &amp; Mentor', 'Glasswing Health &middot; Cape Town (Remote)', logo('glasswing'))}
${entry('4400000002', 'Node.js Engineer', 'Juniper &middot; Rail &middot; Western Cape, South Africa (Hybrid)')}
${entry('4400000001', 'Senior Software Engineer &amp; Mentor', 'Glasswing Health &middot; Cape Town (Remote)')}
</table><a href="https://www.linkedin.com/comm/jobs/search-results/?keywords=node">See all jobs on LinkedIn</a></body></html>`;

const text = `Your job alert for node engineer in Cape Town
2 new jobs match your preferences.
Manage alerts: https://www.linkedin.com/comm/jobs/alerts?x=1

Senior Software Engineer  & Mentor
Glasswing Health
Cape Town

This company is actively hiring
Apply with resume & profile
View job: ${link('4400000001')}

---------------------------------------------------------

Node.js Engineer
Juniper Rail
Western Cape, South Africa
R900K-R1.2M / year

2 connections
View job: ${link('4400000002')}

---------------------------------------------------------

See all jobs on LinkedIn:  https://www.linkedin.com/comm/jobs/search-results/?keywords=node

----------------------------------------

This email was intended for Sam Rivera (Senior Software Engineer)`;

test('alerts: the jobs in the HTML, each once, with its place and how you would work there', () => {
  assert.deepEqual(jobsInAlert({ html, text }), [
    { id: '4400000001', title: 'Senior Software Engineer & Mentor', company: 'Glasswing Health', location: 'Cape Town (Remote)', logo: logo('glasswing').replaceAll('&amp;', '&') },
    { id: '4400000002', title: 'Node.js Engineer', company: 'Juniper · Rail', location: 'Western Cape, South Africa (Hybrid)', logo: null },
  ]);
});

test('alerts: the plain text is enough when the HTML has changed', () => {
  assert.deepEqual(jobsInAlert({ html: '<p>Something new</p>', text }), [
    { id: '4400000001', title: 'Senior Software Engineer & Mentor', company: 'Glasswing Health', location: 'Cape Town', logo: null },
    { id: '4400000002', title: 'Node.js Engineer', company: 'Juniper Rail', location: 'Western Cape, South Africa', logo: null },
  ]);
  assert.deepEqual(jobsInAlert({}), []);
  assert.deepEqual(jobsInAlert({ text: 'Nothing for you today.' }), []);
});

test('alerts: a job repeated by later alerts keeps the first date, and the sign-in tokens stay out', () => {
  const mails = [
    { html, date: new Date('2026-12-09T08:00:00Z') },
    { html: entry('4400000002', 'Node.js Engineer', 'Juniper Rail &middot; Cape Town'), date: new Date('2026-12-07T08:00:00Z') },
  ];
  const jobs = jobsInAlerts(mails);
  assert.deepEqual(jobs.map((j) => [j.externalId, j.postedAt.toISOString().slice(0, 10)]), [['4400000002', '2026-12-07'], ['4400000001', '2026-12-09']]);
  assert.deepEqual(jobs.map((j) => j.seenAt.toISOString().slice(0, 10)), ['2026-12-09', '2026-12-09'], 'it was there when the last email was sent');
  assert.equal(jobs[1].url, 'https://www.linkedin.com/jobs/view/4400000001/');
  assert.ok(!JSON.stringify(jobs).includes('SECRET-TOKEN'));
  assert.ok(jobs.every((j) => j.source === 'linkedin_alerts' && j.description === '' && isLinkedInJob(j)));
});

test('search results: each card with its company and that company\'s logo', () => {
  const card = (id, company, image) => `<li><div class="base-card"><a class="base-card__full-link" href="https://za.linkedin.com/jobs/view/node-engineer-at-x-${id}?position=1"></a>
<div class="search-entity-media"><img class="artdeco-entity-image" data-delayed-url="${image}" data-ghost-url="${STAND_IN}" alt=""></div>
<h3 class="base-search-card__title">Node.js Engineer</h3><h4 class="base-search-card__subtitle"><a href="#">${company}</a></h4></div></li>`;
  const jobs = parseCards(`<ul>${card('4400000003', 'Glasswing Health', logo('glasswing'))}${card('4400000004', 'Juniper Rail', STAND_IN)}</ul>`);
  assert.deepEqual(jobs.map((j) => [j.externalId, j.company, j.logo]), [
    ['4400000003', 'Glasswing Health', 'https://media.licdn.com/dms/image/v2/ABC/company-logo_100_100/0/1/glasswing?e=1&v=beta&t=xyz'],
    ['4400000004', 'Juniper Rail', null],
  ]);
});

test("sources: LinkedIn's own pages are only searched when you switch that on", () => {
  assert.equal(isSourceOn(new Map(), 'linkedin'), false);
  assert.equal(isSourceOn(new Map([['linkedin', true]]), 'linkedin'), true);
  assert.equal(isSourceOn(new Map(), 'linkedin_alerts'), true);
  assert.equal(isSourceOn(new Map([['greenhouse', false]]), 'greenhouse'), false);
});

test('sources: one that still needs something in .env is skipped, and says what', () => {
  const find = (name) => ALL_SOURCES.find((s) => s.name === name);
  const names = ['GMAIL_USER', 'GMAIL_APP_PASSWORD', 'ADZUNA_APP_ID', 'ADZUNA_APP_KEY', 'JOOBLE_API_KEY'];
  const before = Object.fromEntries(names.map((n) => [n, process.env[n]]));
  try {
    for (const n of names) delete process.env[n];
    for (const name of ['linkedin_alerts', 'adzuna', 'jooble']) {
      assert.equal(isSourceReady(find(name)), false, name);
      assert.match(find(name).needs, /in \.env$/);
    }
    assert.equal(isSourceReady(find('greenhouse')), true);
    Object.assign(process.env, { GMAIL_USER: 'sam@example.com', GMAIL_APP_PASSWORD: 'x', ADZUNA_APP_ID: 'x' });
    assert.equal(isSourceReady(find('linkedin_alerts')), true);
    assert.equal(isSourceReady(find('adzuna')), false, 'it needs both the id and the key');
  } finally {
    for (const n of names) if (before[n] === undefined) delete process.env[n]; else process.env[n] = before[n];
  }
});

test('a pasted posting keeps its lines, loses stray space and has to be long enough', () => {
  const posting = `About the job\r\n\r\n\r\n\r\nWe  build\u00a0scheduling software.   \n  - Node.js\n  - Vue\n${'You have shipped products before. '.repeat(8)}`;
  assert.match(cleanPosting(posting), /^About the job\n\nWe build scheduling software\.\n- Node\.js\n- Vue\nYou have shipped/);
  assert.equal(cleanPosting('x'.repeat(50_000)).length, 20_000);
  assert.throws(() => cleanPosting('Senior Engineer, Glasswing'), /too short/);
  assert.throws(() => cleanPosting(null), /too short/);
});
