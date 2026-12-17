import { test } from 'node:test';
import assert from 'node:assert/strict';
import { factsOf } from '../src/facts.js';
import { parseSalary, extractSalary, payOf, payText } from '../src/salary.js';
import { detectVisaSponsorship, detectWorkMode, offersRelocation } from '../src/visa.js';
import { filterJob } from '../src/filters.js';
import { compileRules, setActiveRules } from '../src/rules.js';
import { DEFAULT_FILTER_RULES } from '../src/rule-defaults.js';
import { eachPlace } from '../src/regions.js';
import { validateProfile } from '../src/candidate.js';
import { fixAccents } from '../src/http.js';
import { placesOfRow } from '../src/db.js';
import { isRelevant } from '../src/sources/collect.js';
import { newestThread, readComment } from '../src/sources/hackernews.js';
import { placeFor, toJob } from '../src/sources/himalayas.js';
import { payIn, placesOf } from '../src/sources/ashby.js';
import { textOf } from '../src/sources/lever.js';

const pay = (text, location) => { const s = parseSalary(text, { location }); return s && `${payText(payOf({ salary_min_usd: s.minUsd, salary_max_usd: s.maxUsd, salary_currency: s.currency }))} ${s.period}`.replace(/\u00a0/g, ' '); };

test('pay: as employers write it', () => {
  for (const [text, expected] of [
    ['Annual Salary:\n$370,000 — $450,000 USD', '$370k to $450k annual'],
    ['USA base pay range (CA, WA, NY, NJ, CT) per year: $115,000 - $155,000', '$115k to $155k annual'],
    ['The base salary ranges from $95,000 to $120,000 plus equity. Rent is due monthly.', '$95k to $120k annual'], // "monthly" is about something else
    ['The estimated base salary range is between 35 000 - 45 000 PLN gross monthly', 'PLN 420k to PLN 540k monthly'],
    ["Salary: CHF 100'000 - 120'000 per year", 'CHF 100k to CHF 120k annual'],
    ['RAL: 37.000€ - 45.000€', '€37k to €45k annual'],
    ['The base salary for this role ranges from $218,500.00 to $288,000.00', '$218.5k to $288k annual'],
    ['Compensation: 80 - 120k EUR', '€80k to €120k annual'],
    ['Pay rate: $60 - $70 per hour', '$125k to $145.5k hourly'],
    ['We pay £500 - £600 per day', '£115k to £138k daily'],
  ]) assert.equal(pay(text), expected, text);
});

test('pay: other money is not the pay', () => {
  for (const text of [
    'We raised $150 million in Series D funding at a $2.25 billion valuation and pay well.',
    'We have raised more than $100m from top investors. Salary depends on experience.',
    'An annual learning budget of $10,000 comes on top of the salary.',
    'We automate how over $100B in annual spend flows through 50,000 companies.',
    'You earn the trust of 24,000 customers.',
  ]) assert.equal(parseSalary(text), null, text);
});

test("pay: whose dollar it is, and which of two countries' pay", () => {
  assert.equal(parseSalary('Base pay range of $120,000 to $195,000', { location: 'Toronto, Canada' }).currency, 'CAD');
  assert.equal(parseSalary('Base pay range of $120,000 to $195,000', { location: 'Remote, US; Toronto, Canada' }).currency, 'USD');
  const both = 'US employees base pay: $166,000 — $208,000 USD\nCanadian employees base pay: $157,000 — $196,000 CAD';
  assert.equal(parseSalary(both, { location: 'Toronto' }).currency, 'CAD');
  assert.equal(parseSalary(both, { location: 'New York' }).currency, 'USD');
});

test('pay: it is found at the end of a long posting, and the numbers of a source come first', () => {
  const long = { title: 'Engineer', description: `${'We build things people use every day.\n'.repeat(400)}Pay Range\n$136,000 — $160,000 USD` };
  assert.equal(extractSalary(long).minUsd, 136_000);
  const sent = extractSalary({ ...long, pay: { min: 60_000, max: 80_000, currency: 'EUR' } });
  assert.deepEqual([sent.currency, sent.period], ['EUR', 'annual']);
  assert.equal(extractSalary({ title: 'Engineer', pay: { min: 50, max: 60, currency: 'USD', period: 'hourly' } }).minUsd, 104_000);
});

test('visa: a sentence that says no is no', () => {
  for (const text of [
    'This position is not eligible for immigration sponsorship.', 'Visa sponsorship is not offered for this role.', 'Quay does not currently offer visa sponsorship for this role',
    'Relocation and visa sponsorship will not be provided for this internship.', 'This role requires active work authorization in the US.', 'U.S. citizenship is required.',
    'Must be authorized to work in the U.S. without the need for current or future employer sponsorship', 'sponsorship is not offered.', 'US citizen/visa only',
  ]) assert.equal(detectVisaSponsorship(text), 'no_sponsorship', text);
});

test('visa: a sentence that offers it', () => {
  for (const text of [
    "Visa sponsorship: We do sponsor visas! However, we aren't able to successfully sponsor visas for every role and every candidate.",
    'We are able to offer visa sponsorship for this role.', 'Quay is willing to sponsor eligible candidates for employment visas.', 'Visa: Will sponsor.',
    'We do not provide relocation assistance but can help with the visa process.', 'Comprehensive relocation support including flights, shipping and visas.',
  ]) assert.equal(detectVisaSponsorship(text), 'sponsors_visa', text);
});

test('visa: what says nothing about it', () => {
  for (const text of [
    'This position is not eligible for relocation assistance.', 'Relocation assistance may be available.', 'Will you now or in the future require visa sponsorship?',
    'An offer may depend on export laws without sponsorship for an export license.', 'You find executive sponsors across the company.', 'Employer-sponsored health plans',
    'Familiarity with BIN sponsorship models (Visa, Mastercard)', 'You prepare H-1B petitions for our clients.', 'Applicants must have current work authorization in their location.',
    'We own the conference and sponsorship strategy.', 'You defend against state-sponsored attackers.',
  ]) assert.equal(detectVisaSponsorship(text), 'unknown', text);
});

test('moving: offered, or not', () => {
  assert.equal(offersRelocation('We offer relocation assistance to new employees.'), true);
  assert.equal(offersRelocation('This position is not eligible for relocation assistance.'), false);
  assert.equal(offersRelocation('Zero-downtime relocation of databases.'), false);
});

test('work mode: what the job says, not what the company does', () => {
  for (const [location, text, expected, title] of [
    ['Seattle', 'We help entrepreneurs start a business from anywhere in the world.', 'unknown'],
    ['São Paulo', 'As a perk, we have up to four weeks per year of fully remote work.', 'unknown'],
    ['Berlin', "We're remote-first, but this role is hybrid: part home, part office.", 'hybrid'],
    ['Utrecht', 'You know cloud and hybrid infrastructure.', 'unknown'],
    ['Warsaw', 'This is a 100% remote position.', 'remote'],
    ['Warsaw', '', 'remote', 'Senior Engineer (Remote)'],
    ['Hybrid in Porto or remote', '', 'remote'],
    ['Anywhere in the World', '', 'remote'],
    ['New York', 'This role works from our office 3 days per week. #LI-Hybrid', 'hybrid'],
    ['New York', 'We work from our offices on Mondays, Tuesdays and Thursdays. #LI-Onsite', 'hybrid'],
    ['New York', 'It requires in-person presence four days per week.', 'hybrid'],
    ['New York', 'It requires in-person work five days per week.', 'onsite'],
    ['New York', 'Commuter Benefits (In-Office Only)', 'unknown'],
    ['New York', 'Come and build with us. #LI-Onsite', 'onsite'],
    ['London', 'We are in office 5 days a week in London. In Porto, employees work in the office three days a week.', 'onsite'],
    ['Singapore', 'Work type and set-up: Contract, (Onsite)', 'onsite'],
    ['Lahore (On-site)', 'A remote-first company', 'onsite'],
  ]) assert.equal(detectWorkMode(location, text, title), expected, `${location}: ${text}`);
});

test("facts: what a source says outright counts before the text", () => {
  const job = { title: 'Engineer', location: 'Munich', description: 'On-site position. Salary: €50k - €60k a year', workMode: 'remote', pay: { min: 70_000, max: 80_000, currency: 'EUR' } };
  const facts = factsOf(job);
  assert.equal(facts.work_mode, 'remote');
  assert.equal(payText(payOf(facts)), '€70k to €80k');
});

test('relevance: an app for drivers is not a job for a driver', () => {
  const about = 'We make software for truck drivers. Your recruiter will tell you about customer support.';
  assert.equal(isRelevant({ title: 'Senior Full Stack Engineer', description: about }), true);
  assert.equal(isRelevant({ title: 'Truck Driver', description: about }), false);
});

test('places: one excluded country of several keeps the job', () => {
  assert.deepEqual(eachPlace('India, Pakistan, Philippines'), ['India', 'Pakistan', 'Philippines']);
  assert.deepEqual(eachPlace('Bengaluru, Karnataka, India'), ['Bengaluru, Karnataka, India']);
  assert.deepEqual(eachPlace('Berlin, Germany; Remote, Spain'), ['Berlin, Germany', 'Remote, Spain']);
  const profile = validateProfile({ homeCountry: 'Egypt' });
  setActiveRules(compileRules([...DEFAULT_FILTER_RULES, { kind: 'location_exclude', pattern: 'india', is_regex: 0 }]));
  const verdict = (location, more) => filterJob({ title: 'Senior Vue Engineer', company: 'Quay', description: '', location, workMode: 'unknown', ...more }, { profile });
  assert.equal(verdict('India, Egypt, Philippines').keep, true);
  assert.equal(verdict('Bengaluru, Karnataka, India').keep, false);
  assert.equal(verdict('Bengaluru, India', { places: 'Cairo, Egypt' }).keep, true, 'put up for two places');
  setActiveRules(null);
});

test('hackernews: the newest thread, and never one from years ago', () => {
  const now = Date.parse('2026-12-17');
  const story = (title, created_at) => ({ title, created_at, objectID: created_at });
  const old = story('Ask HN: Who is hiring right now?', '2020-03-23T16:00:00Z');
  const here = story('Ask HN: Who is hiring? (December 2026)', '2026-12-01T16:00:00Z');
  assert.equal(newestThread([old, story('Ask HN: Who wants to be hired? (December 2026)', '2026-12-01T16:00:01Z'), story('Ask HN: Who is hiring? (November 2026)', '2026-11-02T16:00:00Z'), here], now), here);
  assert.equal(newestThread([old], now), null);
});

test('hackernews: company, role and place from the first line', () => {
  const job = readComment({ id: 7, created_at: '2026-12-02', text: 'Quay (YC S21) | Berlin or REMOTE (EU) | Senior Full-Stack Engineer | Full-time | https://quay.example<p>We use TypeScript.' });
  assert.deepEqual([job.company, job.title, job.location, job.workMode], ['Quay', 'Senior Full-Stack Engineer', 'EU', 'remote']);
});

test('himalayas: your country stands first when a job is open to many', () => {
  assert.equal(placeFor([], 'Kenya'), 'Worldwide');
  assert.equal(placeFor(['Germany', 'Spain'], 'Kenya'), 'Germany, Spain');
  const many = ['Austria', 'Brazil', 'Chile', 'Ghana', 'India', 'Kenya', 'Peru'];
  assert.equal(placeFor(many, 'Kenya'), 'Remote, Kenya and 6 other countries');
  const job = toJob({ guid: 'a', title: 'Engineer', companyName: 'Quay', minSalary: 30, maxSalary: 40, currency: 'USD', salaryPeriod: 'hourly', locationRestrictions: many }, 'Kenya');
  assert.equal(filterJob({ ...job, title: 'Vue Engineer' }, { profile: validateProfile({ homeCountry: 'Kenya' }) }).keep, true);
  assert.equal(factsOf(job).salary_min_usd, 62_400);
});

test('ashby and lever: places, pay and requirements that stand in fields of their own', () => {
  assert.equal(placesOf({ location: 'London', secondaryLocations: [{ location: 'Berlin' }, { location: 'London' }] }), 'London; Berlin');
  assert.deepEqual(payIn({ summaryComponents: [{ compensationType: 'EquityPercentage', minValue: 1 }, { compensationType: 'Salary', interval: '1 YEAR', currencyCode: 'USD', minValue: 189_000, maxValue: 330_000 }] }),
    { min: 189_000, max: 330_000, currency: 'USD', period: 'annual' });
  assert.equal(payIn({ summaryComponents: [] }), null);
  assert.match(textOf({ descriptionPlain: 'About us', lists: [{ text: 'Requirements', content: '<li>Five years of Vue</li>' }] }), /About us[\s\S]*Requirements[\s\S]*• Five years of Vue/);
});

test('fixAccents: text saved in the wrong encoding', () => {
  const broken = Buffer.from('Scientist – Geometry, Zürich', 'utf8').toString('latin1');
  assert.equal(fixAccents(broken), 'Scientist – Geometry, Zürich');
  assert.equal(fixAccents('Zürich – São Paulo'), 'Zürich – São Paulo');
});

test('relevance: a developer is one in other languages, and whoever put the job up', () => {
  for (const title of ['Senior Frontendutvecklare (React)', 'Softwareentwickler (m/w/d)', 'Développeur web senior', 'React Developer with AI Engineering - Tech Recruiter', 'Senior Front End Consultant (Angular)', 'UI/UX Designer & Frontend Developer', 'Lead Software Engineer, Clinical']) {
    assert.equal(isRelevant({ title }), true, title);
  }
  for (const title of ['Sales Engineer', 'Technical Recruiter - Engineering', 'Product Manager, Frontend Developer Platform', 'Software Project Manager', 'Marketing Consultant']) {
    assert.equal(isRelevant({ title }), false, title);
  }
});

test('filters: what is remote or open to the world, and pay at home', () => {
  const profile = validateProfile({ homeCountry: 'Kenya', homeCountryCities: ['Nairobi', 'Mombasa'], onsiteCities: ['Nairobi'], needsVisaAbroad: true, openToRelocation: true });
  const verdict = (more) => filterJob({ title: 'Senior Vue Engineer', company: 'Quay', description: '', workMode: 'unknown', visaSignal: 'unknown', ...more }, { profile, minSalaryUsd: 30_000 }).keep;
  assert.equal(verdict({ location: 'Mombasa, Kenya' }), false);
  assert.equal(verdict({ location: 'Mombasa, Kenya', workMode: 'remote' }), true);
  assert.equal(verdict({ location: 'Mombasa, Kenya', title: 'Senior Vue Engineer - Fully Remote' }), true);
  assert.equal(verdict({ location: 'Singapore', workMode: 'remote' }), false);
  assert.equal(verdict({ location: 'Singapore', workMode: 'remote', title: 'Vue Engineer (Fully Remote, Worldwide)' }), true);
  assert.equal(verdict({ location: 'Nairobi, Kenya', salaryMaxUsd: 14_000, salaryCurrency: 'PKR' }), true);
  assert.equal(verdict({ location: 'Nairobi, Kenya', salaryMaxUsd: 14_000, salaryCurrency: 'USD' }), false);
});

test("places: what the employer's own site says counts for more than a job site", () => {
  assert.deepEqual(placesOfRow({ location: 'Anywhere in the World', places: 'Anywhere in the World\nRemote, Canada', own_places: 'Remote, Canada' }), { location: 'Remote, Canada', places: null });
  assert.deepEqual(placesOfRow({ location: 'Remote, Canada', places: 'Anywhere in the World\nRemote, Canada', own_places: 'Remote, Canada\nBerlin' }), { location: 'Remote, Canada', places: 'Berlin' });
  assert.deepEqual(placesOfRow({ location: 'Berlin', places: 'Berlin\nHamburg', own_places: null }), { location: 'Berlin', places: 'Hamburg' });
  assert.deepEqual(placesOfRow({ location: 'Berlin' }), { location: 'Berlin', places: null });
});
