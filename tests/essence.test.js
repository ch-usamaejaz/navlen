import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isOpenToYou, knownFacts, languagesAsked, localsOnly, mostPossible, whatItAsks, writtenIn, yearsAsked } from '../src/essence.js';
import { buildFullPrompt, buildQuickPrompt, ceilingOf, withLanguages } from '../src/gemini.js';
import { DEFAULT_PROMPTS } from '../src/prompts.js';
import { validateProfile } from '../src/candidate.js';

const profile = validateProfile({ homeCountry: 'Kenya' });
const resume = { yearsOfExperience: 7, skills: { web: ['TypeScript', 'React', 'Node.js'] }, experience: [{ title: 'Senior Engineer', company: 'Quay', highlights: ['Built a React app'] }] };
const job = (more) => ({ title: 'Senior Engineer', company: 'Northlight', location: 'Berlin, Germany', description: '', visaSignal: 'unknown', workMode: 'unknown', ...more });

test('whatItAsks: a long posting keeps its start and what it asks for, however far down', () => {
  const blurb = 'We make lamps that people love. '.repeat(150);
  const text = whatItAsks(`Senior engineer for our lamp shop.\n${blurb}\nWhat you bring\n• Ten years of Java\n• German C1`);
  assert.match(text, /^Senior engineer for our lamp shop\.[\s\S]*\[…\]\nWhat you bring\n• Ten years of Java\n• German C1$/);
  assert.ok(text.length < 1000);
  assert.equal(whatItAsks('Short  and\n\n clear'), 'Short and\nclear');
  assert.equal(whatItAsks(blurb, 500).length, 500, 'no such part: the start');
});

test("whatItAsks: a job board's own level isn't the employer's", () => {
  assert.doesNotMatch(whatItAsks('Four years of Vue. Show more\n\nShow less\n\nSeniority level\n\nEntry level\n\nEmployment type\n\nFull-time'), /entry level/i);
});

test('yearsAsked: what the posting asks for, and the lower end of a range', () => {
  assert.equal(yearsAsked('• 10+ years of professional engineering experience'), 10);
  assert.equal(yearsAsked("Tu as entre 4 et 9 ans d'expérience en développement"), 4);
  assert.equal(yearsAsked('3 - 5 years of experience with Vue, 2 years of experience with SQL'), 3);
  assert.equal(yearsAsked('After 14 years in software we still love it.'), null);
  assert.equal(yearsAsked('Our company has 20 years of experience in lamps.'), null);
});

test('languages: asked for, only welcome, or in the resume', () => {
  assert.deepEqual(languagesAsked('Fluent German and English required.', resume), ['German']);
  assert.deepEqual(languagesAsked('German is a plus.', resume), []);
  assert.deepEqual(languagesAsked('Our German customers love us.', resume), []);
  assert.deepEqual(languagesAsked('Fluent German required.', { ...resume, languages: ['German (C1)'] }), []);
  assert.deepEqual(languagesAsked('Fluent German required.', resume, 'Austria'), [], 'the language of your country');
  assert.deepEqual(languagesAsked('Fluent French required.', resume, 'Switzerland'), []);
  assert.deepEqual(languagesAsked('Fluent German and Urdu required.', resume, 'Pakistan'), ['German']);
});

test('writtenIn: a posting in another language', () => {
  const german = 'Wir suchen dich für unser Team in Hamburg. Du entwickelst mit uns die Plattform und arbeitest eng mit Design und Produkt zusammen. Wir bieten dir flexible Arbeitszeiten, eine offene Kultur und viel Raum für deine Ideen. Bei uns sind alle willkommen, und wir freuen uns auf deine Bewerbung.';
  assert.equal(writtenIn(german), 'German');
  assert.equal(writtenIn('We are looking for a senior engineer to join our team. You will build the platform together with design and product, and you will have a lot of room for your own ideas. We offer flexible hours and an open culture, and everybody is welcome here.'), null);
});

test('knownFacts: what stands in the way, from the whole text', () => {
  const facts = knownFacts(job({ description: `${'Lamps. '.repeat(900)}\nRequirements\n• 12+ years of experience\n• Java and Spring Boot\n• Fluent German`, visaSignal: 'no_sponsorship' }), { resume, profile }).join('; ');
  for (const part of ["doesn't sponsor visas", 'Java', 'asks for 12 years', 'requires German']) assert.ok(facts.includes(part), `${part}: ${facts}`);
  assert.deepEqual(knownFacts(job({ description: 'TypeScript and React.' }), { resume, profile }), []);
});

test('knownFacts: whom a remote job is for', () => {
  const where = (location, description = '') => knownFacts(job({ location, workMode: 'remote', description }), { resume, profile }).join();
  assert.match(where('Remote, United States'), /don't include Kenya/);
  assert.match(where('Remote, United States', 'We hire globally.'), /but the text says "we hire globally"/i);
  assert.match(where('Nairobi, Kenya (Remote)'), /open to Kenya/);
  assert.match(where('Worldwide'), /the whole world/);
  assert.match(where('Madrid, Spain', 'Pay: $90/hour\nLocation: Remote - Worldwide'), /Location: Remote - Worldwide/);
  assert.equal(where('Remote'), '');
});

test('the prompts carry what was read', () => {
  const one = job({ location: 'Remote, United States', places: 'Remote, Canada', workMode: 'remote', description: 'React and TypeScript.' });
  const full = buildFullPrompt({ resume, profile, template: DEFAULT_PROMPTS.full_score, job: one });
  assert.match(full, /Location: Remote, United States; Remote, Canada\n/);
  assert.match(full, /Read from the whole posting: remote, but only from places that don't include Kenya\./);
  assert.match(buildQuickPrompt(resume, ['[job 1] x']), /Look for what the candidate lacks/);
});

test('localsOnly: a job abroad for people who live there already', () => {
  const only = (description, more) => localsOnly(job({ description, ...more }), 'Kenya');
  for (const text of [
    'You currently live in the Netherlands.', 'You live in and have the right to work in the Netherlands.', 'We are considering candidates who are already based in Germany.',
    "For this position, we'll only consider applications from people who are already living in Switzerland.", 'We are not taking applications in consideration outside of the Netherlands.',
    'This role is open only to candidates residing in Ontario.',
  ]) assert.equal(only(text), true, text);
  for (const text of [
    'You are currently based in Berlin or willing to relocate.', 'If you currently live in Paris, you can work from our office.', 'The salary only applies to candidates residing in California.',
    'Our customers currently live in 40 countries.', 'You understand issues outside of the main code base.', 'Candidates must be currently based in Kenya.',
  ]) assert.equal(only(text), false, text);
  assert.equal(only('You currently live in Mombasa.', { location: 'Mombasa, Kenya' }), false, 'a job at home');
});

test('mostPossible: the quick score has the same limits as the full one', () => {
  const most = (more) => mostPossible(job(more), { resume, profile });
  assert.equal(most({ description: 'TypeScript and React.' }), 100);
  assert.equal(most({ description: 'Requirements\n• Fluent German' }), 55);
  assert.equal(most({ description: 'You currently live in Germany.' }), 55);
  assert.equal(most({ location: 'Remote - United States', workMode: 'remote' }), 55);
  assert.equal(most({ location: 'Remote - United States', workMode: 'remote', visaSignal: 'sponsors_visa' }), 100);
  assert.equal(most({ description: 'Requirements\n• Java\n• Kubernetes\n• Terraform' }), 74);
});

test('isOpenToYou: your country among many, or the whole world', () => {
  const open = (location) => isOpenToYou(job({ location, workMode: 'remote' }), profile);
  assert.equal(open('Remote, Kenya and 53 other countries'), true);
  assert.equal(open('Worldwide'), true);
  assert.equal(open('Remote - United States'), false);
});

test('ceilingOf: a job you cannot get is no match, whatever else fits', () => {
  assert.equal(ceilingOf({ locationFit: 'region_locked', visaOutlook: 'unclear' }), 55);
  assert.equal(ceilingOf({ locationFit: 'region_locked', visaOutlook: 'offered' }), 100);
  assert.equal(ceilingOf({ locationFit: 'relocation', visaOutlook: 'excluded' }), 30);
  assert.equal(ceilingOf({ locationFit: 'home_country', visaOutlook: 'not_needed' }), 100);
  assert.equal(ceilingOf({ locationFit: 'relocation', visaOutlook: 'likely' }, ['German']), 55);
  assert.deepEqual(withLanguages({ missingSkills: ['Go', 'German C1'] }, ['German']).missingSkills, ['Go', 'German C1']);
  assert.deepEqual(withLanguages({ missingSkills: ['Go'] }, ['German']).missingSkills, ['German', 'Go']);
});
