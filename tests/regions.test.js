// Remote jobs that only hire somewhere else: what a location says, and what the filter does with it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { countryCode, remoteElsewhere, saysAnywhere } from '../src/regions.js';
import { filterJob } from '../src/filters.js';
import { judge } from '../src/postings.js';
import { validateProfile } from '../src/candidate.js';
import { placeOf } from '../src/sources/weworkremotely.js';
import { placeIn } from '../src/sources/hackernews.js';
import { compileRules, setActiveRules } from '../src/rules.js';
import { DEFAULT_FILTER_RULES } from '../src/rule-defaults.js';

const from = (home, location, workMode = 'remote', cities = []) => remoteElsewhere({ location, workMode }, home, cities);

test('a remote job for one country or region is out of reach from another', () => {
  for (const location of [
    'Remote - United States', 'Remote US', 'US-Remote', 'Remote (U.S.)', 'USA Only', 'US based', 'United States', 'Remote, AMER', 'North America Only', 'Latin America Only',
    'Remote-Friendly (Travel Required), United States', 'Anywhere in the US', 'Remote (California, Washington, and Oregon Only)', 'Remote, New York, NY, US', 'CA-Remote-British Columbia',
    'Remote, Canada; Remote, United States', 'US / Remote (US)', 'BR / CO / PE / AR / Remote (BR; CO; PE; AR)', 'Remote within Canada or United States', 'Remote - Ontario, Canada',
    'Europe Only', 'Remote, London UK', 'Remote (Deutschland)', 'Denmark, Remote; Spain, Remote; The Netherlands, Remote', 'Remote, Türkiye', 'Remote, KSA', 'Remote Poland', 'Remote, Japan',
  ]) assert.deepEqual(from('Kenya', location), { hasOffice: false }, location);
});

test('one that may be open to you is not', () => {
  for (const location of [
    'Remote', 'Anywhere in the World', 'Worldwide', 'Remote, Global', 'Remote / Remote', 'Remote - Kenya', 'Remote, EMEA', 'Africa Only', 'Remote, US; Remote, EMEA', 'ZA / KE / Remote (ZA; KE)', 'US\nRemote, Kenya',
  ]) assert.equal(from('Kenya', location), null, location);
  assert.equal(from('Kenya', 'Nakuru (Remote)', 'remote', ['Nakuru']), null, 'a city from the profile');
  assert.equal(from('Pakistan', 'Remote, APAC'), null);
  assert.equal(from('Pakistan', 'Remote, EMEA'), null, 'some count it in');
  assert.equal(from('Germany', 'Remote, Europe'), null);
  assert.equal(from('United States', 'Remote (CA)'), null);
  assert.equal(from('US', 'Remote, Georgia'), null, 'the state');
  assert.equal(from('India', 'Remote, IN'), null);
  assert.deepEqual(from('India', 'Remote in the US'), { hasOffice: false }, '"in" is a word');
  assert.deepEqual(from('Germany', 'Remote, APAC'), { hasOffice: false });
});

test("what isn't understood stays open", () => {
  for (const location of ['Remote (West Coast)', 'US/EU timezone', 'Remote, Atlantis', 'N/A', 'Hybrid - London', 'Austin, TX or Remote', 'Berlin, BE, DE / Remote', 'Remote; Remote Canada', '', null]) {
    assert.equal(from('Kenya', location), null, String(location));
  }
  assert.equal(from('Narnia', 'Remote, US'), null, 'nor does a country nobody knows');
  assert.equal(from('', 'Remote, US'), null);
  assert.equal(from('Kenya', 'Berlin, Germany', 'unknown'), null, 'not a remote job');
});

test('a city to work in is an office, a city to live in is not', () => {
  for (const location of ['San Francisco, CA, US; Remote, US', 'London, UK; Remote, UK', 'Toronto, Remote in Canada', 'Seattle, WA, US / Remote (US)', 'London, England']) {
    assert.deepEqual(from('Kenya', location), { hasOffice: true }, location);
  }
  for (const location of ['Remote, London UK', 'Berlin (Remote)']) assert.deepEqual(from('Kenya', location), { hasOffice: false }, location);
});

test('countryCode knows a country by the names people type', () => {
  assert.deepEqual(['Kenya', 'UAE', 'USA', 'uk', 'Türkiye', 'Czech Republic', 'Georgia', 'Europe', 'London', '', null].map(countryCode),
    ['KE', 'AE', 'US', 'GB', 'TR', 'CZ', 'GE', null, null, null, null]);
});

test('saysAnywhere reads sentences about hiring, not about the team or the customers', () => {
  assert.equal(saysAnywhere('Fully Remote. We hire  globally. No offices.'), 'We hire globally');
  assert.equal(saysAnywhere('A team that hires people from anywhere'), 'hires people from anywhere');
  assert.equal(saysAnywhere('We are open to candidates from anywhere in the world.'), 'open to candidates from anywhere');
  assert.equal(saysAnywhere('This role is 100% remote, worldwide.'), '100% remote, worldwide');
  for (const text of [
    'a fully remote, globally distributed team', 'customers worldwide', 'Work from anywhere for four weeks a year', 'our global team', 'open to candidates anywhere in the US', null,
  ]) assert.equal(saysAnywhere(text), null, String(text));
});

test("We Work Remotely: the employer's own line counts for more than the site's label", () => {
  const at = (text) => placeOf('Anywhere in the World', text);
  assert.equal(at('Headquarters: Remote - USA URL: https://quay.example We build quays.'), 'Remote - USA');
  assert.equal(at('Headquarters: San Francisco, CA, US; Remote, US\nURL: https://quay.example'), 'San Francisco, CA, US; Remote, US');
  for (const text of ['Headquarters: Remote\nURL: https://quay.example', 'Headquarters: 100% Remote', 'Headquarters: Lisbon URL: https://quay.example', 'Headquarters: URL: https://remote.example', 'We build quays. Headquarters: Remote - USA', '', null]) {
    assert.equal(at(text), 'Anywhere in the World', String(text));
  }
  assert.equal(placeOf('USA Only', 'Headquarters: Remote, Global'), 'USA Only', 'the employer chose that');
  assert.equal(placeOf(undefined, ''), 'Remote');
  assert.deepEqual(from('Kenya', at('Headquarters: Remote - USA URL: https://quay.example')), { hasOffice: false });
});

test('Hacker News: only the first line says where a job may be done from', () => {
  for (const [text, place] of [
    ['Quay | Frontend Developer | REMOTE Worldwide | Full-time', 'Worldwide'], ['Quay | Global | Remote', 'Worldwide'], ['Quay | Remote (Worldwide)', 'Worldwide'], ['Quay | Remote, anywhere | Vue', 'Worldwide'],
    ['Quay | New York, Remote (USA) | Full-time\nA place where anybody can draw.', 'USA'], ['Quay | Remote (anywhere in the US)', 'anywhere in the US'],
    ['Quay | REMOTE | Full-time\nUsed by 500 companies worldwide.', 'Remote'], ['Quay is a global leader in quays. Remote.', 'Remote'],
  ]) assert.equal(placeIn(text), place, text);
});

test('the filter drops them, unless you could go there', () => {
  setActiveRules(compileRules(DEFAULT_FILTER_RULES));
  const job = { title: 'Senior Vue Engineer', company: 'Quay', description: 'Vue.js and TypeScript.', workMode: 'remote', location: 'Remote - United States' };
  const me = (more = {}) => validateProfile({ homeCountry: 'Kenya', openToRelocation: true, needsVisaAbroad: true, ...more });
  const verdict = (change = {}, profile = me(), ctx = {}) => filterJob({ ...job, ...change }, { profile, ...ctx });

  assert.equal(verdict().reason, 'remote, but not from Kenya: Remote - United States');
  assert.equal(verdict({ location: 'Remote, EMEA' }).keep, true);
  assert.equal(verdict({ workMode: 'onsite', location: 'Austin, TX' }).keep, true, 'moving there is another question');
  assert.equal(verdict({ places: 'Remote, EMEA' }).keep, true, 'the same job is open nearer by');
  assert.equal(verdict({ places: 'Remote, Canada' }).keep, false);

  const office = { location: 'Austin, TX, US; Remote, US' };
  assert.equal(verdict(office).keep, true);
  assert.equal(verdict({ visaSignal: 'sponsors_visa' }).keep, true);
  for (const change of [office, { visaSignal: 'sponsors_visa' }]) assert.equal(verdict(change, me({ openToRelocation: false })).keep, false, 'not for who stays');
  assert.equal(verdict({}, me({ needsVisaAbroad: false })).keep, true, 'who may work anywhere can just move');

  assert.equal(verdict({ description: 'Vue.js. We hire globally.' }).keep, true, 'the block says to ask');
  assert.equal(verdict({}, me(), { otherRegions: false }).keep, true, 'switched off');
  assert.equal(verdict({}, validateProfile({ homeCountry: 'United States' })).keep, true);
});

test('a posting that says both gets a note to ask', () => {
  const now = new Date('2026-12-15T12:00:00Z');
  const job = { source: 'ashby', externalId: 'quay-1', company: 'Quay', location: 'Remote, AMER', url: 'https://quay.example/1' };
  const posting = { ...job, postedAt: now, firstSeenAt: now, lastSeenAt: now, goneAt: null };
  const anywhere = { words: 'We hire globally', home: 'Kenya' };
  const v = judge(job, [posting], { now, anywhere });
  assert.deepEqual([v.state, v.short, v.lines[0].text], ['doubt', 'Ask where they hire',
    'It\'s for "Remote, AMER", but the text says "We hire globally". Ask them whether that includes Kenya']);
  const long = 'Remote, Canada; Remote, France; Remote, United States';
  assert.match(judge({ ...job, location: long }, [], { now, anywhere }).lines[0].text, /^It's for other places, but the text says/);
  assert.equal(judge(job, [{ ...posting, goneAt: now }], { now, anywhere }).short, 'No longer open', 'that matters more');
});
