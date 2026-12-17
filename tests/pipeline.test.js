import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { stripHtml, decodeEntities, redactUrl, request } from '../src/http.js';
import { loadConfidentialTerms, redactConfidential, redactDeep, findConfidential } from '../src/confidential.js';
import { capPerCompany } from '../src/ranking.js';
import { classifyEmail, findMatchingJob, norm } from '../src/inbox.js';
import { collectSettled } from '../src/sources/collect.js';

test('stripHtml: entity-encoded markup (Greenhouse) becomes plain text', () => {
  const greenhouse = '&lt;div class=&quot;content-intro&quot;&gt;&lt;h2&gt;About Vercel:&lt;/h2&gt;\n&lt;p&gt;We build &amp;amp; ship.&lt;/p&gt;&lt;ul&gt;&lt;li&gt;Vue&lt;/li&gt;&lt;li&gt;Node&lt;/li&gt;&lt;/ul&gt;&lt;/div&gt;';
  assert.equal(stripHtml(greenhouse), 'About Vercel:\n\nWe build & ship.\n\n• Vue\n• Node');
});

test('stripHtml: plain HTML keeps paragraph breaks, drops scripts, decodes entities', () => {
  const out = stripHtml('<p>Hello&nbsp;world</p><p>It&#39;s &ldquo;fine&rdquo;</p><script>x()</script>');
  assert.equal(out, "Hello world\n\nIt's “fine”");
});

test('decodeEntities: decodes once, so encoded entities stay as text', () => {
  assert.equal(decodeEntities('&amp;lt;b&amp;gt;'), '&lt;b&gt;');
  assert.equal(decodeEntities('&#x27;a&#39; &unknown;'), "'a' &unknown;");
});

test('redactUrl: hides credential query params', () => {
  const u = redactUrl('https://api.adzuna.com/v1/api/jobs/gb/search/1?app_id=abc&app_key=secret123&what=node');
  assert.doesNotMatch(u, /abc|secret123/);
  assert.match(u, /what=node/);
  assert.match(redactUrl('https://x.test/search?keywords=staff+engineer&api_key=k1'), /keywords=staff\+engineer&api_key=\*\*\*/);
});

const TERMS = loadConfidentialTerms('Acme Pay Portal=>a payments developer portal;Acme=>a fintech client;Re:Build=>an internal platform;Bare');

test("request: an address from somebody else can't lead anywhere it likes, nor send without end", async () => {
  const asked = [];
  const server = createServer((req, res) => {
    asked.push(req.url);
    if (req.url === '/away') return res.writeHead(302, { Location: '/private' }).end();
    if (req.url === '/round') return res.writeHead(302, { Location: '/round' }).end();
    if (req.url === '/moved') return res.writeHead(301, { Location: '/logo' }).end();
    return res.end(Buffer.alloc(req.url === '/large' ? 5000 : 100));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const at = (path) => `http://127.0.0.1:${server.address().port}${path}`;
  const get = (path) => request(at(path), { as: 'bytes', retries: 0, maxBytes: 1000, allow: (url) => !url.endsWith('/private') });
  try {
    assert.equal((await get('/moved')).body.length, 100);
    await assert.rejects(get('/away'), { status: 400 });
    assert.ok(!asked.includes('/private'));
    await assert.rejects(get('/round'), /redirects too often/);
    await assert.rejects(get('/large'), { status: 413 });
  } finally { server.close(); server.closeAllConnections(); }
});

test('confidential: longest name first, punctuation-safe, case-insensitive', () => {
  const s = 'I led the Acme Pay Portal at ACME and built re:build plus Bare tooling.';
  const out = redactConfidential(s, TERMS);
  assert.equal(out, 'I led a payments developer portal at a fintech client and built an internal platform plus a client project tooling.');
  assert.deepEqual(findConfidential(out, TERMS), []);
});

test('confidential: does not touch partial words', () => {
  assert.equal(redactConfidential('Acmeville and Bareback', TERMS), 'Acmeville and Bareback');
});

test('confidential: redactDeep walks arrays and objects', () => {
  const out = redactDeep({ bullets: ['Shipped Acme features'], n: 3 }, TERMS);
  assert.deepEqual(out, { bullets: ['Shipped a fintech client features'], n: 3 });
});

test('capPerCompany: keeps at most N per company, honours earlier picks and the limit', () => {
  const jobs = [
    { id: 1, company: 'Airbnb' }, { id: 2, company: 'airbnb ' }, { id: 3, company: 'Airbnb' },
    { id: 4, company: 'Vercel' }, { id: 5, company: '' }, { id: 6, company: '' }, { id: 7, company: 'Vercel' },
  ];
  const { kept, skipped } = capPerCompany(jobs, { perCompany: 2, limit: 10, alreadyTaken: new Map([['vercel', 1]]) });
  assert.deepEqual(kept.map((j) => j.id), [1, 2, 4, 5, 6]);
  assert.equal(skipped, 2);
  assert.equal(capPerCompany(jobs, { perCompany: 2, limit: 2 }).kept.length, 2);
});

test('classifyEmail: acknowledgement subject beats scheduling words in the body', () => {
  const c = classifyEmail('Application received: Senior Engineer', 'If your profile matches, we would like to schedule a call.');
  assert.equal(c.type, 'application_ack');
});

test('classifyEmail: rejection with a thank-you subject is still a rejection', () => {
  const c = classifyEmail('Thank you for applying', 'Unfortunately, we will not be moving forward with your application.');
  assert.equal(c.type, 'rejection');
});

test('classifyEmail: real interview invite', () => {
  assert.equal(classifyEmail('Next steps', 'We would like to schedule an interview with you this week.').type, 'interview_invite');
});

const JOBS = [
  { id: 1, company: 'LinkedIn', title: 'Principal Staff Software Engineer' },
  { id: 2, company: 'Saltmarsh Studio', title: 'Senior Software Engineer - Node' },
  { id: 3, company: 'Copperkite', title: 'Senior Frontend Engineer' },
].map((j) => ({ ...j, normCompany: norm(j.company), normTitle: norm(j.title), status: 'new' }));

test('inbox: LinkedIn "application was sent to X" matches X, not the LinkedIn job', () => {
  const m = findMatchingJob(JOBS, 'LinkedIn', 'jobs-noreply@linkedin.com',
    'Sam, your application was sent to Saltmarsh Studio', 'Senior Software Engineer - Node ... LinkedIn footer');
  assert.equal(m.job.id, 2);
  assert.equal(m.platformApplicationSent, true);
});

test('inbox: other platform emails (digests, alerts) are ignored', () => {
  assert.equal(findMatchingJob(JOBS, 'LinkedIn', 'jobs-noreply@linkedin.com', 'View Bramblecode jobs and your next steps', 'Saltmarsh Studio is hiring'), null);
});

test('inbox: a job at LinkedIn is not matched by a body mention of LinkedIn', () => {
  const m = findMatchingJob(JOBS, 'Careers', 'careers@northlight.example', 'Your Freelancer Renewal Application is Rejected', 'Apply via LinkedIn. Principal Staff Software Engineer');
  assert.equal(m, null);
});

test('inbox: body-only company match needs the title too', () => {
  const weak = findMatchingJob(JOBS, 'Recruiter', 'talent@agency.example', 'Opportunity', 'Our client Copperkite is hiring a backend developer');
  assert.equal(weak, null);
  const strong = findMatchingJob(JOBS, 'Recruiter', 'talent@agency.example', 'Opportunity', 'Your application for Senior Frontend Engineer at Copperkite');
  assert.equal(strong.job.id, 3);
});

test('inbox: company names match whole words, not substrings', () => {
  const jobs = [
    { id: 10, company: 'Wing', title: 'Senior Software Engineer, Full Stack' },
    { id: 11, company: 'Very LLC', title: 'Senior Software Engineer' },
  ].map((j) => ({ ...j, normCompany: norm(j.company) }));
  // "wing" is inside "following"; "very" is inside "deliverygroup".
  assert.equal(findMatchingJob(jobs, 'Careers', 'jobs@airgroupcareers.example',
    'Thank you for your application for Senior Software Engineer - FullStack', 'Following your application, the team will review it.'), null);
  assert.equal(findMatchingJob(jobs, 'Basketry', 'no-reply@deliverygroup.example',
    'Thank you for your application with Basketry - Software Engineer II', ''), null);
});

test('inbox: sender domain names the employer; accents are ignored', () => {
  const jobs = [
    { id: 20, company: 'Velvetleaf', title: 'Software Engineer, AI SDK' },
    { id: 21, company: 'Ceibo España & Latam', title: 'Senior Frontend Engineer' },
  ].map((j) => ({ ...j, normCompany: norm(j.company) }));
  const v = findMatchingJob(jobs, 'Velvetleaf Recruiting', 'no-reply@velvetleaf.example', 'Thank you for applying!', 'Software Engineer, AI SDK');
  assert.equal(v.job.id, 20);
  assert.equal(v.confidence, 'high');
  const u = findMatchingJob(jobs, 'LinkedIn', 'jobs-noreply@linkedin.com', 'Sam, your application was sent to Ceibo Espana & Latam', '');
  assert.equal(u.job.id, 21);
});

test('collectSettled: partial failures are warnings, total failure throws', () => {
  const ok = { status: 'fulfilled', value: [1] };
  const bad = { status: 'rejected', reason: new Error('boom') };
  assert.deepEqual(collectSettled([ok, bad], ['a', 'b']), { values: [[1]], warnings: ['b: boom'] });
  assert.throws(() => collectSettled([bad, bad], ['a', 'b']), /all 2 request\(s\) failed/);
});
