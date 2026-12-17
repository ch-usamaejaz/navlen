import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseSalary, extractSalary, payOf } from '../src/salary.js';
import { detectVisaSponsorship, detectWorkMode } from '../src/visa.js';
import { computeDedupHash } from '../src/postings.js';
import { classifyRole } from '../src/relevance.js';

test('salary parser: USD range with k suffix', () => {
  const r = parseSalary('Compensation: $120k - $180k per year');
  assert.equal(r.currency, 'USD');
  assert.equal(r.minUsd, 120_000);
  assert.equal(r.maxUsd, 180_000);
  assert.equal(r.period, 'annual');
});

test('salary parser: full dollar amounts with commas', () => {
  const r = parseSalary('Salary range: $150,000 - $200,000 per year');
  assert.equal(r.minUsd, 150_000);
  assert.equal(r.maxUsd, 200_000);
});

test('salary parser: EUR converted to USD', () => {
  const r = parseSalary('Salary: €80k - €120k annual');
  assert.equal(r.currency, 'EUR');
  assert.ok(r.minUsd > 80_000);
  assert.ok(r.maxUsd < 140_000);
});

test('payOf: what the posting said, in its own currency', () => {
  const stored = (text) => { const r = parseSalary(text); return { salary_min_usd: r.minUsd, salary_max_usd: r.maxUsd, salary_currency: r.currency }; };
  assert.deepEqual(payOf(stored('Salary: €75k - €90k a year')), { min: 75_000, max: 90_000, currency: 'EUR' });
  assert.deepEqual(payOf(stored('Salary range: $150,000 - $200,000 per year')), { min: 150_000, max: 200_000, currency: 'USD' });
  assert.deepEqual(payOf({ salary_min_usd: 100_000, salary_max_usd: null, salary_currency: null }), { min: 100_000, max: 100_000, currency: 'USD' });
  assert.equal(payOf({ salary_min_usd: null }), null);
});

test('salary parser: rejects without salary keyword nearby', () => {
  // "we have 24M users" should NOT parse as $24M salary
  assert.equal(parseSalary('we have 24M happy users'), null);
});

test('salary parser: rejects single number without k suffix', () => {
  assert.equal(parseSalary('Located in 90210 zip code'), null);
});

test('visa: detects no-sponsorship phrases', () => {
  assert.equal(detectVisaSponsorship('Must be authorized to work in the US'), 'no_sponsorship');
  assert.equal(detectVisaSponsorship('US Citizens Only please'), 'no_sponsorship');
  assert.equal(detectVisaSponsorship('We are unable to sponsor visas'), 'no_sponsorship');
});

test('visa: detects sponsor-friendly phrases', () => {
  assert.equal(detectVisaSponsorship('We offer visa sponsorship and relocation package'), 'sponsors_visa');
  assert.equal(detectVisaSponsorship('Happy to sponsor H1B for the right candidate'), 'sponsors_visa');
});

test('visa: unknown when silent', () => {
  assert.equal(detectVisaSponsorship('We are hiring a senior software engineer'), 'unknown');
});

test('work mode: detects remote', () => {
  assert.equal(detectWorkMode('Remote', ''), 'remote');
  assert.equal(detectWorkMode('San Francisco, CA', 'Fully remote position'), 'remote');
});

test('work mode: detects hybrid + onsite', () => {
  assert.equal(detectWorkMode('Berlin, Germany', 'Hybrid working model'), 'hybrid');
  assert.equal(detectWorkMode('New York, NY', 'On-site position'), 'onsite');
});

test('dedup hash: same title+company produces same hash', () => {
  const a = computeDedupHash('Senior Software Engineer', 'Vercel');
  const b = computeDedupHash('Senior Software Engineer', 'Vercel');
  assert.equal(a, b);
});

test('dedup hash: handles em-dash and Sr. abbreviation', () => {
  const a = computeDedupHash('Senior Software Engineer — Platform', 'Vercel');
  const b = computeDedupHash('Sr Software Engineer - Platform', 'Vercel');
  assert.equal(a, b);
});

test('dedup hash: a company is the same with and without its legal form', () => {
  assert.equal(computeDedupHash('Staff Engineer', 'Quay, Inc.'), computeDedupHash('Staff Engineer', 'Quay'));
  assert.notEqual(computeDedupHash('Staff Engineer', 'Quay'), computeDedupHash('Staff Engineer', 'Quayside'));
});

test('dedup hash: different parens content stays different', () => {
  const a = computeDedupHash('Senior SWE (Localization)', 'Mozilla');
  const b = computeDedupHash('Senior SWE (WebExtensions)', 'Mozilla');
  assert.notEqual(a, b);
});

test('relevance: accepts JS engineering titles', () => {
  assert.ok(classifyRole('Senior Full Stack Engineer Vue.js Node.js').keep);
  assert.ok(classifyRole('Lead Frontend Developer React').keep);
});

test('relevance: rejects non-engineering titles', () => {
  assert.ok(!classifyRole('Customer Success Manager').keep);
  assert.ok(!classifyRole('Sales Account Executive').keep);
  assert.ok(!classifyRole('Marketing Director').keep);
});

test('relevance: rejects non-JS stacks', () => {
  assert.ok(!classifyRole('Senior Ruby on Rails Engineer').keep);
  assert.ok(!classifyRole('Senior iOS Developer').keep);
  assert.ok(!classifyRole('Solidity Smart Contract Engineer').keep);
});

test('classifyRole: rejects with specific reason', () => {
  const r = classifyRole('Office Assistant', [], 'general admin role');
  assert.equal(r.keep, false);
  assert.match(r.reason, /non-engineering/);
});
