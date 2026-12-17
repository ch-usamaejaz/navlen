// Who is behind a job: whom a company's remote jobs are for, and what shows that it exists.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { boardPage, companyFilterSql, companyLines, hiresHere, reachOf, readListed, readPostings, remoteLines } from '../src/employers.js';
import { inRegion, remoteReach } from '../src/regions.js';

const me = { home: 'Kenya', homeCities: ['Nakuru'] };
const posting = (location, more = {}) => ({ source: 'ashby', location, workMode: 'remote', description: '', ...more });
const facts = (company, ...postings) => readPostings(company, postings, me);

test('whom a remote job is for', () => {
  for (const [location, reach] of [
    ['Remote, Global', 'anywhere'], ['Worldwide', 'anywhere'], ['Anywhere in the World', 'anywhere'], ['Kenya', 'home'], ['Nakuru (Remote)', 'home'],
    ['Remote - United States', 'elsewhere'], ['Anywhere in Europe', 'elsewhere'], ['Remote', 'unclear'], ['Remote, EMEA', 'unclear'], [null, 'unclear'],
  ]) assert.equal(remoteReach({ location, workMode: 'remote' }, me.home, me.homeCities), reach, String(location));
  assert.equal(remoteReach({ location: 'Berlin', workMode: 'hybrid' }, me.home), null);
});

test("a job site's label isn't the employer's word", () => {
  const on = (source, location) => reachOf(posting(location, { source }), me.home, me.homeCities);
  assert.equal(on('weworkremotely', 'Anywhere in the World'), 'unclear', 'what it calls every job');
  assert.equal(on('weworkremotely', 'Remote, Global'), 'anywhere', "the employer's own line");
  assert.equal(on('weworkremotely', 'USA Only'), 'elsewhere');
  assert.equal(on('remotive', 'Anywhere in the World'), 'anywhere');
});

test('all of its postings together say whether a company hires where you live', () => {
  const hires = (f, listed = null) => hiresHere(f, listed, 'KE');
  const us = posting('Remote - United States');
  assert.equal(hires(facts('Quay', us, us, posting('Remote, Global'))), 'yes');
  assert.equal(hires(facts('Quay', us, posting('Remote, Kenya'))), 'yes');
  assert.equal(hires(facts('Quay', us, us, posting('Remote'))), 'no');
  assert.equal(hires(facts('Quay', us)), null, 'one posting is too little for a no');
  assert.equal(hires(facts('Quay', us, us, posting('Remote'), posting('Remote'), posting('Remote'))), null);
  assert.equal(hires(facts('Quay', us, posting('Remote', { description: 'We hire globally.' }))), 'yes');
  assert.equal(hires(facts('Quay', { ...us, description: 'We hire globally.' })), null, 'it contradicts itself');
  assert.equal(hires(facts('Quay', posting('Berlin', { workMode: 'onsite' }))), null);
});

test('the list of remote companies only fills in what the postings leave open', () => {
  const us = posting('Remote - United States');
  const world = { region: 'worldwide', policy: 'remote-first' };
  assert.equal(hiresHere(facts('Quay', posting('Remote')), world, 'KE'), 'yes');
  assert.equal(hiresHere(facts('Quay', posting('Remote')), { ...world, policy: 'hybrid' }, 'KE'), null, 'offices all over the world');
  assert.equal(hiresHere(facts('Quay', us), world, 'KE'), null);
  for (const listed of [world, { region: 'americas' }]) assert.equal(hiresHere(facts('Quay', posting('Berlin', { workMode: 'onsite' })), listed, 'KE'), null, 'no remote job seen');
  assert.equal(hiresHere(facts('Quay', us, us), world, 'KE'), null, 'they disagree');
  assert.equal(hiresHere(facts('Quay', us), { region: 'americas' }, 'KE'), 'no');
  assert.equal(hiresHere(facts('Quay', posting('Remote, Global')), { region: 'americas' }, 'KE'), 'yes', 'its own word counts for more');
  assert.equal(hiresHere(facts('Quay', us), { region: 'other' }, 'KE'), null);
  assert.deepEqual(['europe', 'americas-europe', 'asia-pacific', 'other'].map((r) => inRegion('DE', r)), [true, true, false, null]);
});

test('recruiters and hidden names are told apart, and say nothing about who hires', () => {
  const f = facts('Harbor Recruitment', posting('Remote, Global'));
  assert.equal(f.kind, 'recruiter');
  assert.equal(hiresHere(f, null, 'KE'), null);
  assert.deepEqual(remoteLines(f, null, 'Kenya'), []);
  assert.equal(facts('Quay', posting('Remote', { description: 'This position is posted by Quay on behalf of a partner company.' })).kind, 'recruiter');
  assert.equal(facts('Quay', posting('Remote', { description: 'You look after our client applications.' })).kind, null);
  for (const name of ['Confidential', 'Stealth AI Startup', 'Undisclosed']) assert.equal(facts(name, posting('Remote')).kind, 'hidden', name);
  assert.match(companyLines({ kind: 'hidden' }, false)[0].text, /^They keep their name back/);
});

test('in words: where it hires', () => {
  const say = (f, listed = null) => remoteLines({ ...f, listed }, null, 'Kenya').map((l) => l.text);
  const us = posting('Remote - United States');
  const world = posting('Remote, Global');
  assert.deepEqual(say(facts('Quay', world, world, us)), ['Hires worldwide: 2 of the 3 remote jobs Navlen has seen are open to anyone, 1 only to people elsewhere']);
  assert.deepEqual(say(facts('Quay', world, us, us)), ['Hires worldwide for some jobs: 1 of the 3 remote jobs Navlen has seen is open to anyone, 2 only to people elsewhere']);
  assert.deepEqual(say(facts('Quay', world)), ['The one remote job Navlen has seen is open to anyone']);
  assert.deepEqual(say(facts('Quay', us)), ['The one remote job Navlen has seen is for people elsewhere']);
  assert.deepEqual(say(facts('Quay', us, us)), ['All 2 remote jobs Navlen has seen are for people elsewhere']);
  assert.deepEqual(say(facts('Quay', us, us, posting('Remote'))), ["2 of the 3 remote jobs Navlen has seen are for people elsewhere, and the other one doesn't say"]);
  assert.deepEqual(say(facts('Quay', posting('Remote'))), ["The one remote job Navlen has seen doesn't say who can apply"]);
  assert.deepEqual(say(facts('Quay', posting('Remote, Kenya'))), ['The one remote job Navlen has seen names Kenya']);
  assert.deepEqual(say(facts('Quay', posting('Berlin', { workMode: 'onsite' }))), []);
  assert.deepEqual(remoteLines({ ...facts('Quay'), listed: { region: 'europe', slug: 'quay' } }, 'no', 'Kenya'), [{ text: 'Remote in Tech lists it as hiring in Europe', url: 'https://remoteintech.company/companies/quay/' }]);
});

test('in words: what shows that it exists, and never that it is fake', () => {
  const lines = companyLines({ board: { url: 'https://jobs.ashbyhq.com/quay' }, registers: [{ list: 'nl', name: 'Quay B.V.' }] }, true);
  assert.deepEqual(lines.map((l) => l.text), ['Has a careers page of its own', '"Quay B.V." is on an official list of employers in the Netherlands']);
  assert.ok(lines.every((l) => l.url.startsWith('https://')));
  const [nothing] = companyLines({ registers: [] }, false);
  assert.match(nothing.text, /which proves nothing/);
  assert.doesNotMatch(nothing.text, /fake|scam|fraud/i);
});

test('the list and the boards are read as they are written', () => {
  const page = '---\ntitle: "Quay Works"\nslug: quay-works\nwebsite: https://quay.example\nregion: worldwide\nremote_policy: fully-remote\n---\n\n## Quay\nregion: mars\n';
  assert.deepEqual(readListed(page), { name: 'Quay Works', slug: 'quay-works', region: 'worldwide', policy: 'fully-remote' });
  assert.deepEqual(readListed(page.replaceAll('\n', '\r\n')), { name: 'Quay Works', slug: 'quay-works', region: 'worldwide', policy: 'fully-remote' });
  assert.equal(readListed('# Quay'), null);
  assert.equal(boardPage('greenhouse', 'quay-works-4012345'), 'https://boards.greenhouse.io/quay-works');
  assert.equal(boardPage('ashby', 'quay-0a1b2c3d-1111-4222-8333-444455556666'), 'https://jobs.ashbyhq.com/quay');
  assert.equal(boardPage('ashby', 'quay'), null);
  assert.equal(boardPage('adzuna', 'quay-12'), null);
});

test('the filter only takes the values it knows', () => {
  assert.match(companyFilterSql('yes', 'REMOTE'), /^\(REMOTE AND EXISTS .*cc\.hires = 'yes'/);
  assert.match(companyFilterSql('unknown', 'REMOTE'), /cc\.known = 0/);
  for (const value of ['', undefined, "yes' OR 1=1"]) assert.equal(companyFilterSql(value, 'REMOTE'), null, String(value));
});
