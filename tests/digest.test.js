import { test } from 'node:test';
import assert from 'node:assert/strict';
import { digestEmail } from '../src/digest-email.js';
import { reasonNotToSend } from '../src/digest.js';

const NOW = new Date('2026-12-10T09:20:00');
const run = (over = {}) => ({
  id: 7, runDate: '2026-12-10', status: 'ok', error: null, warnings: [], digestSentAt: null,
  counts: { fetched: 3412, flash_scored: 30, kits_built: 1 }, ...over,
});
const kit = { id: 1, title: 'Senior Engineer', company: 'Acme', location: 'Remote (EMEA)', workMode: 'remote', url: 'https://acme.example/1', score: 93, pay: { min: 75_000, max: 90_000, currency: 'EUR' } };
const match = { id: 2, title: 'Backend Engineer', company: 'Beta', location: 'Dublin, Ireland', workMode: 'hybrid', url: 'https://beta.example/2', score: 71, breakdown: 'No visa needed', reasoning: 'Your stack.' };
const followUp = { id: 3, title: 'Staff Engineer', company: 'Gamma', followUpAt: '2026-12-09T12:00:00', followUpNote: 'Email the recruiter' };
const email = (over = {}) => digestEmail({
  run: run(), kits: [], jobs: [], followUps: [], waiting: 0, spend: 0.68, matchScore: 60, base: 'http://localhost:5173', ...over,
}, NOW);

test('digest: the subject says what there is to do, and which day it is', () => {
  assert.match(email({ kits: [{ ...kit, posting: 'Open for 7 months' }] }).text, /Open for 7 months\./, 'what to look out for');
  assert.equal(email({ kits: [kit], jobs: [match, match], followUps: [followUp] }).subject, '1 application ready to send, 2 more matches, 1 follow-up due (Thu 10 Dec)');
  assert.equal(email({ jobs: [match] }).subject, '1 new match (Thu 10 Dec)');
  assert.equal(email().subject, 'No new matches (Thu 10 Dec)');
  assert.equal(email({ run: run({ status: 'failed', error: 'MySQL went away' }) }).subject, 'The run on Thu 10 Dec failed');
});

test('digest: what needs you leads, as numbered stops with a link that starts there', () => {
  const { html: raw, text } = email({ kits: [kit], jobs: [match], followUps: [followUp] });
  const html = raw.replaceAll('\u00a0', ' ');
  assert.match(html, /<h1[^>]*>1 application is ready to send<\/h1>/);
  assert.match(html, /href="http:\/\/localhost:5173\/\?job=1&amp;apply=1"[^>]*>Check and send</);
  assert.match(html, /href="http:\/\/localhost:5173\/\?job=3&amp;apply=1"[^>]*>Follow up</);
  assert.match(text, /on the employer's site\. That takes about 3 minutes\./);
  const order = ['1 application is ready to send</h1>', 'Apply to Acme<', 'Follow up with Gamma<', '1 more match</h2>', '3,412 postings read</h2>'].map((t) => html.indexOf(`>${t}`));
  assert.deepEqual(order, [...order].sort((a, b) => a - b));
  assert.ok(order.every((i) => i > 0));
  assert.match(text, /1\. Apply to Acme \(93\)\n {2}Senior Engineer\n {2}Remote \(EMEA\), €75k to €90k\n {2}Check and send: http:\/\/localhost:5173\/\?job=1&apply=1/);
  assert.match(text, /2\. Follow up with Gamma\n {2}Staff Engineer, due yesterday\n {2}Email the recruiter/);
  assert.match(text, /Dublin, Ireland, hybrid/);
});

test('digest: without an application the follow-ups lead, and without those the matches', () => {
  assert.match(email({ jobs: [match], followUps: [followUp] }).text, /^1 follow-up is due\n\n1\. Follow up with Gamma\n[^]*\n1 new match to look through\n/);
  assert.match(email({ jobs: [match] }).text, /^1 new match to look through\n\nBeta \(71\)\n/);
  assert.match(email().text, /^Nothing new today\nNothing scored 60 or more\.\n/);
});

test('digest: the run is told in a sentence', () => {
  assert.match(email({ jobs: [match], waiting: 12 }).text, /30 scored in full, 1 application written and \$0\.68 spent on Gemini\. 12 more look good and wait for a full score/);
  assert.match(email({ jobs: [match], withoutText: 3 }).text, /\. 3 jobs sound right but came without their text\. Paste it in Navlen and they get a score\./);
});

test('digest: on the free plan it names the free quota and no price', () => {
  const { html, text } = email({ jobs: [match], waiting: 12, spend: null });
  assert.match(text, /30 scored in full and 1 application written, all on Google's free AI quota\. 12 more look good/);
  assert.doesNotMatch(html + text.replace(/\$\d+k/g, ''), /\$\d|spent/);
});

test('digest: a failed run says what went wrong, a partial one what had problems', () => {
  const failed = email({ run: run({ status: 'failed', error: 'MySQL went away' }) });
  assert.match(failed.html, /<h1[^>]*>The run on Thu 10 Dec failed<\/h1>/);
  assert.match(failed.text, /^The run on Thu 10 Dec failed\n\nWhat went wrong:\n- MySQL went away/);
  assert.match(email({ run: run({ status: 'partial', warnings: ['jooble: timed out'] }) }).text, /Some steps had problems:\n- jooble: timed out/);
});

test('digest: a posting cannot put markup in the email', () => {
  const { html } = email({ jobs: [{ ...match, title: '<img src=x onerror=alert(1)>', url: 'https://x.example/"><script>' }] });
  assert.ok(!html.includes('<img') && !html.includes('<script'));
});

test('digest: it goes out once per run, and only with news', () => {
  const on = { enabled: true };
  const nothing = { run: run(), kits: [], jobs: [], followUps: [] };
  assert.match(reasonNotToSend(nothing, on), /no new applications/);
  // Applications alone are news too, even when every match got one.
  assert.equal(reasonNotToSend({ ...nothing, kits: [kit] }, on), null);
  assert.equal(reasonNotToSend({ ...nothing, jobs: [match] }, on), null);
  assert.equal(reasonNotToSend({ ...nothing, followUps: [followUp] }, on), null);
  assert.equal(reasonNotToSend({ ...nothing, run: run({ status: 'failed' }) }, on), null);
  assert.match(reasonNotToSend({ ...nothing, kits: [kit], run: run({ digestSentAt: NOW }) }, on), /already sent/);
  assert.match(reasonNotToSend({ ...nothing, kits: [kit] }, { enabled: false }), /turned off/);
});
