// Is the job real? What a job's postings say about it, without a database.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { judge, mayBeListed } from '../src/postings.js';
import { agoToDate, extractEmbeddedJobs } from '../src/sources/ycombinator.js';
import { parsePosting } from '../src/sources/linkedin.js';
import { fetchBoards } from '../src/sources/collect.js';
import { analysisSummaryLine } from '../src/analysis.js';

const now = new Date('2026-12-15T12:00:00Z');
const ago = (days) => new Date(now - days * 86_400_000);
const job = { source: 'greenhouse', externalId: 'quay-1', company: 'Quay', location: 'Leeds, UK', url: 'https://quay.example/1', notOnOwnSite: false };
/** A posting like the job's own, put up `up` days ago and seen today. */
const posting = (up, more = {}) => ({ ...job, postedAt: ago(up), firstSeenAt: ago(up), lastSeenAt: ago(0.2), goneAt: null, ...more });
const linkedIn = { source: 'linkedin', externalId: '77', url: 'https://linkedin.example/77', location: 'Leeds, England, United Kingdom' };
const say = (postings, change = {}) => judge({ ...job, ...change }, postings, { now });
const texts = (verdict) => verdict.lines.map((l) => l.text);

test('a job on the employer\'s own site is open, with the way there', () => {
  const v = say([posting(5)]);
  assert.deepEqual([v.state, v.short, v.lines], ['open', '', [{ text: "Open on Quay's own site", url: job.url }]]);
});

test('gone from the employer\'s own site, also when another site still shows it', () => {
  assert.deepEqual(say([posting(5, { goneAt: ago(1) })]).state, 'gone');
  const v = judge({ ...job, ...linkedIn }, [posting(40, { goneAt: ago(1) }), posting(2, linkedIn)], { now });
  assert.equal(v.short, 'No longer open');
  assert.deepEqual(texts(v), ["Gone from Quay's own site, though LinkedIn still shows it"]);
});

test("a name that ends in s", () => {
  assert.equal(texts(say([posting(5)], { company: 'Quay Books' }))[0], "Open on Quay Books' own site");
});

test('the same title in another city is another opening', () => {
  const dublin = posting(3, { externalId: 'quay-2', location: 'Dublin', url: 'https://quay.example/2' });
  const v = say([posting(5, { goneAt: ago(1) }), dublin]);
  assert.equal(v.state, 'gone');
  assert.deepEqual(v.lines[1], { text: 'The same job is open in Dublin', url: dublin.url });
  assert.equal(say([posting(5), { ...dublin, goneAt: ago(1) }]).state, 'open');
});

test('when its posting is gone but another one is up, the link goes there', () => {
  const v = judge({ ...job, ...linkedIn }, [posting(9, { ...linkedIn, goneAt: ago(1) }), posting(9)], { now });
  assert.deepEqual([v.state, v.url], ['open', job.url]);
});

test('closed on a site that says so', () => {
  const v = judge({ ...job, ...linkedIn }, [posting(9, { ...linkedIn, goneAt: ago(1) })], { now });
  assert.deepEqual([v.state, texts(v)], ['gone', ['Closed, says LinkedIn']]);
  // Adzuna never says that a job is closed, so nothing is known about this one.
  assert.equal(judge({ ...job, source: 'adzuna' }, [posting(9, { source: 'adzuna' })], { now }).state, null);
});

test('open for months, by the earliest date of any posting that is still up', () => {
  const v = judge({ ...job, ...linkedIn }, [posting(2, linkedIn), posting(210)], { now });
  assert.deepEqual([v.state, v.short], ['doubt', 'Open for 7 months']);
  assert.deepEqual([say([posting(119)]).state, say([posting(121)]).state], ['open', 'doubt']);
  assert.deepEqual(['60', '74', '80', '365', '800'].map((d) => judge(job, [posting(Number(d))], { now, oldDays: 60 }).short),
    ['Open for 9 weeks', 'Open for 11 weeks', 'Open for 3 months', 'Open for a year', 'Open for 2 years']);
});

test("a posting that wasn't seen for a while says nothing, however old it is", () => {
  const v = judge({ ...job, source: 'adzuna' }, [posting(210, { source: 'adzuna', lastSeenAt: ago(30) })], { now });
  assert.deepEqual([v.state, v.lines], [null, []]);
});

test('put up again and again', () => {
  const times = [200, 120, 2].map((d, i) => posting(d, { externalId: `quay-${i}`, goneAt: d > 2 ? ago(d - 20) : null }));
  const v = say(times, { externalId: 'quay-2' });
  assert.deepEqual([v.state, v.short, texts(v)[0]], ['doubt', 'Keeps coming back', 'Put up 3 times since May 2026']);
  const twice = say(times.slice(1), { externalId: 'quay-2' });
  assert.deepEqual([twice.state, texts(twice)], ['open', ['Put up before, in August 2026', "Open on Quay's own site"]], 'twice can happen to anyone');
  // Three offices at once, or the same job on three sites, is one time.
  assert.equal(say([posting(9), posting(8, { externalId: 'quay-8' }), posting(2, linkedIn)]).short, '');
});

test("not on the employer's own site", () => {
  const v = judge({ ...job, ...linkedIn, notOnOwnSite: true }, [posting(2, linkedIn)], { now });
  assert.deepEqual([v.state, v.short, texts(v)], ['doubt', 'Not on their own site', ["Not on Quay's own site under this title"]]);
});

test('the other places a job is on: each site once, and none that is gone', () => {
  const v = say([posting(5), posting(5, linkedIn), posting(5, { ...linkedIn, source: 'linkedin_alerts', externalId: '78', url: 'https://linkedin.example/78' }),
    posting(5, { source: 'adzuna', externalId: '5', url: 'https://adzuna.example/5', goneAt: ago(1) })]);
  assert.deepEqual(v.others.map((o) => o.source).map((s) => s.replace('_alerts', '')), ['linkedin']);
});

test('mayBeListed: titles differ from site to site, so only a clear no is a no', () => {
  const open = ['Senior Software Engineer, Payments Platform', 'Staff Engineer, Search (Berlin)', 'Account Executive'];
  for (const title of ['Payments Platform Engineer', 'Senior Software Engineer', 'Full Stack Engineer', 'Staff Engineer - Search', 'Search Engineer @ Quay']) {
    assert.ok(mayBeListed(title, open, 'Quay'), title);
  }
  assert.ok(!mayBeListed('Staff iOS Engineer, App Foundation', open, 'Quay'));
});

test('fetchBoards: the whole board is handed over, the jobs are those in your line of work', async () => {
  const opening = (title) => ({ title, externalId: title, description: 'React and Node.js' });
  const board = { id: 1, company: 'Quay', slug: 'quay', ats: 'greenhouse' };
  const { jobs, listings, boardResults } = await fetchBoards([board], async () => [opening('Senior Frontend Engineer'), opening('Office Manager')]);
  assert.deepEqual(jobs.map((j) => j.title), ['Senior Frontend Engineer']);
  assert.deepEqual(listings.map((l) => [l.board.slug, l.openings.length]), [['quay', 2]]);
  assert.equal(boardResults[0].count, 1);
});

test('Y Combinator says about how long a job is there', () => {
  const days = (text) => { const d = agoToDate(text, now.getTime()); return d && Math.round((now - d) / 86_400_000); };
  assert.deepEqual(['11 days', 'about 1 year', 'over 2 years', '3 months', 'about 5 hours', '', undefined].map(days), [11, 365, 730, 91, 0, null, null]);
  const html = '{&quot;id&quot;:7,&quot;title&quot;:&quot;Engineer&quot;,&quot;url&quot;:&quot;/companies/quay/jobs/a-engineer&quot;,&quot;companyName&quot;:&quot;Quay&quot;,&quot;createdAt&quot;:&quot;11 days&quot;}';
  assert.deepEqual([extractEmbeddedJobs(html)[0].url, extractEmbeddedJobs(html)[0].createdAt], ['/companies/quay/jobs/a-engineer', '11 days']);
});

test("LinkedIn's page: its text, and whether they still take applications", () => {
  const page = (more) => `<section class="top-card-layout">Quay</section>${more}<section><div class="description__text description__text--rich"><p>Build it.</p></div></section>`;
  assert.deepEqual(parsePosting(page('')), { text: 'Build it.', closed: false });
  assert.equal(parsePosting(page('<figure class="closed-job"><figcaption>No longer accepting applications</figcaption></figure>')).closed, true);
  assert.deepEqual(parsePosting('<html>Sign in</html>'), { text: null, closed: null });
});

test("the digest's line about a match ends with what to look out for", () => {
  const a = { visaOutlook: 'likely', locationFit: 'relocation', seniorityFit: 'match', missingSkills: [] };
  assert.equal(analysisSummaryLine(a, '', 'Open for 7 months'), 'Sponsorship likely; relocation; no missing skills; open for 7 months');
  assert.equal(analysisSummaryLine(a), 'Sponsorship likely; relocation; no missing skills');
  assert.equal(analysisSummaryLine(null, '', 'Keeps coming back'), 'Keeps coming back');
});
