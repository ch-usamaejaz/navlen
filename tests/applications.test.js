// Candidate profile, versioned prompts, structured scores, application kits and the tracker.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  validateProfile, DEFAULT_PROFILE, ProfileError, profileFromResume, profileVars, candidateContext, writingRulesBlock,
} from '../src/candidate.js';
import {
  DEFAULT_PROMPTS, PROMPT_KINDS, renderTemplate, letterPart, unknownPlaceholders, validatePromptBody, PromptError,
} from '../src/prompts.js';
import { normalizeAnalysis, analysisFilterSql, analysisSummaryLine, VISA_OK } from '../src/analysis.js';
import {
  keywordPattern, computeCoverage, mergeTailored, cleanKitResume, cleanKeywords, isLetterOld, replacesLetter,
} from '../src/kit.js';
import {
  followUpForStatus, parseFollowUpAt, cleanContact, AUTO_FOLLOW_UP_NOTE, TrackerError,
} from '../src/tracker.js';
import { filterJob } from '../src/filters.js';
import { compileRules, setActiveRules } from '../src/rules.js';
import { DEFAULT_FILTER_RULES } from '../src/rule-defaults.js';
import { buildFullPrompt, buildTailorPrompt, buildQuickPrompt, letterText } from '../src/gemini.js';
import { toWinAnsi, buildResumePdf, wrapParagraphs } from '../src/pdf.js';

// Where the candidate of these tests lives, on top of the profile Navlen ships with.
const CAPE_TOWN = {
  homeCountry: 'South Africa', homeCity: 'Cape Town', homeCountryCities: ['Cape Town', 'Johannesburg', 'Durban'], onsiteCities: ['Cape Town'],
};
const profileWith = (changes = {}) => validateProfile({ ...CAPE_TOWN, ...changes });

const baseResume = () => ({
  name: 'Test Person',
  email: 'test@example.com',
  yearsOfExperience: 9,
  summary: 'Old summary.',
  skills: { frontend: ['Vue.js', 'React.js'], backend: ['Node.js', 'GraphQL'] },
  experience: [
    { title: 'Senior Engineer', company: 'Acme', from: '2021', to: 'Present', highlights: ['Built things', 'Mentored juniors'] },
    { title: 'Engineer', company: 'Initech', from: '2018', to: '2021', highlights: ['Shipped features'] },
  ],
  education: [{ degree: 'BSc Computer Science', institution: 'Some University', years: '2014 - 2018' }],
  preferences: { rolesOfInterest: ['Senior Engineer'] },
});

// --- candidate profile ---------------------------------------------------------------------

test('profile: defaults validate, and input is cleaned', () => {
  assert.deepEqual(validateProfile({}, []), { ...DEFAULT_PROFILE });
  const p = profileWith({
    homeCountry: 'USA',
    coreStack: 'Vue, React, vue',
    workModes: 'Remote,Hybrid',
    writingRules: '- First rule\n\n• Second rule',
    needsVisaAbroad: 'false',
    bogus: 1,
  });
  assert.deepEqual(p.coreStack, ['Vue', 'React']);
  assert.deepEqual(p.workModes, ['remote', 'hybrid']);
  assert.deepEqual(p.writingRules, ['First rule', 'Second rule']);
  assert.equal(p.needsVisaAbroad, false);
  assert.equal(p.homeCountry, 'United States', 'a country goes by one name');
  assert.ok(!('bogus' in p));
});

test('profile: required fields and allowed values are enforced', () => {
  assert.throws(() => profileWith({ homeCountry: '  ' }), ProfileError);
  assert.throws(() => profileWith({ coreStack: [] }), /add at least one/);
  assert.throws(() => profileWith({ workModes: ['remote', 'moon'] }), /"moon" is not one of/);
  assert.throws(() => validateProfile(null), ProfileError);
  // Before the country is known, every other field can be saved on its own.
  assert.equal(validateProfile({ homeCity: 'Durban' }, ['homeCity']).homeCity, 'Durban');
  assert.throws(() => validateProfile({ homeCountry: '' }, ['homeCountry']), /Country you live in: required/);
});

test('profile: the first one comes from the resume', () => {
  const p = profileFromResume({
    location: 'Cape Town, Western Cape, South Africa',
    skills: { languages: ['Python', 'TypeScript'], mobile: ['Kotlin'] },
    preferences: { needsVisaSponsorship: false, rolesOfInterest: ['Staff Engineer'] },
  });
  assert.deepEqual([p.homeCountry, p.homeCity, p.homeCountryCities, p.onsiteCities], ['South Africa', 'Cape Town', ['Cape Town'], ['Cape Town']]);
  assert.equal(p.needsVisaAbroad, false);
  assert.equal(p.openToRelocation, true, 'what the resume leaves out stays as shipped');
  assert.deepEqual(p.targetRoles, ['Staff Engineer']);
  assert.ok(!p.avoidStacks.includes('Python') && !p.avoidStacks.includes('Android/Kotlin') && p.avoidStacks.includes('Java'), 'never avoid a skill you have');
  assert.deepEqual(validateProfile(p), p);

  assert.equal(profileFromResume({ location: 'London, UK' }).homeCountry, 'United Kingdom');
  // A state or a single name doesn't say which country it is, so the run asks.
  for (const location of ['Austin, TX', 'Berlin', '', undefined]) assert.equal(profileFromResume({ location }).homeCountry, '', location);
  assert.equal(profileFromResume({ location: 'Austin, TX' }).homeCity, 'Austin');
});

test('profile: context and writing rules describe the candidate', () => {
  const ctx = candidateContext(profileWith());
  assert.match(ctx, /Lives in Cape Town, South Africa/);
  assert.match(ctx, /Needs visa sponsorship for onsite or hybrid roles outside South Africa/);
  assert.match(ctx, /onsite or hybrid only in Cape Town/);
  assert.match(candidateContext(profileWith({ needsVisaAbroad: false })), /Does not need visa sponsorship/);
  assert.match(writingRulesBlock(DEFAULT_PROFILE), /^WRITING RULES/);
  assert.equal(writingRulesBlock(profileWith({ writingRules: [] })), '');
  assert.equal(profileVars(profileWith({ onsiteCities: [] })).onsiteCities, 'anywhere in South Africa');
});

// --- prompts ---------------------------------------------------------------------------------

test('prompts: every built-in template is valid and renders completely', () => {
  const vars = profileVars(profileWith());
  for (const kind of Object.keys(PROMPT_KINDS)) {
    assert.equal(validatePromptBody(kind, DEFAULT_PROMPTS[kind]), DEFAULT_PROMPTS[kind].trim(), kind);
    assert.doesNotMatch(renderTemplate(DEFAULT_PROMPTS[kind], vars), /\{\{/, kind);
  }
});

test('prompts: placeholders render, and unknown ones are refused', () => {
  assert.equal(renderTemplate('{{homeCountry}} / {{ coreStack }} / {{other}}', { homeCountry: 'ZA', coreStack: 'Vue' }), 'ZA / Vue / {{other}}');
  assert.deepEqual(unknownPlaceholders('{{homeCountry}} {{nope}} {{nope}}'), ['nope']);
  const long = 'Score the job carefully and honestly, from 0 to 100. ';
  assert.throws(() => validatePromptBody('full_score', `${long}{{stack}}`), /unknown placeholder: \{\{stack\}\}/);
  assert.throws(() => validatePromptBody('full_score', 'too short'), /too short/);
  assert.throws(() => validatePromptBody('full_score', 'x'.repeat(20001)), /20,000/);
  assert.throws(() => validatePromptBody('nope', long), PromptError);
  assert.equal(validatePromptBody('tailor', `  ${long}\r\n`), long.trim());
});

test('prompts: the full and tailoring prompts carry profile, rules and output format', () => {
  const job = { source: 'greenhouse', title: 'Senior Vue Engineer', company: 'Acme', location: 'Remote', url: 'https://x', tags: [], description: 'Vue and Node.js' };
  const full = buildFullPrompt({ resume: baseResume(), profile: profileWith(), template: DEFAULT_PROMPTS.full_score, job });
  assert.match(full, /helping Test Person, a 9\+ year Senior Engineer/);
  assert.match(full, /CANDIDATE CONTEXT:\n- Lives in Cape Town, South Africa/);
  assert.match(full, /cap at 50/);
  assert.match(full, /WRITING RULES/);
  assert.match(full, /visaOutlook: "not_needed"/);
  assert.doesNotMatch(full, /\{\{|"preferences"/);

  const tailor = buildTailorPrompt({ resume: baseResume(), profile: profileWith(), template: DEFAULT_PROMPTS.tailor, job, keywords: ['Vue.js', 'GraphQL'] });
  assert.match(tailor, /\[0\] Senior Engineer, Acme \(2021 to Present\)\n {2}- Built things/);
  assert.match(tailor, /\[1\] Engineer, Initech/);
  assert.match(tailor, /KEYWORDS ALREADY PICKED FROM THE POSTING: Vue\.js, GraphQL/);
  assert.match(tailor, /frontend: Vue\.js, React\.js/);
  assert.doesNotMatch(tailor, /\{\{/);

  const quick = buildQuickPrompt(baseResume(), ['[job 1] Senior Vue Engineer']);
  assert.match(quick, /Senior-level web engineering role/);
  assert.doesNotMatch(quick, /\{\{|"preferences"|Test Person/);
});

// --- structured analysis -----------------------------------------------------------------------

test('analysis: model output is coerced into the stored shape', () => {
  const a = normalizeAnalysis({
    reasoning: '  Fits well. ',
    matchedSkills: ['Vue', 'vue', ' ', 'React'],
    missingSkills: 'AWS',
    seniorityFit: 'MATCH',
    visaOutlook: 'maybe',
    locationFit: null,
    keywords: Array.from({ length: 30 }, (_, i) => `k${i}`),
  });
  assert.equal(a.summary, 'Fits well.');
  assert.deepEqual(a.matchedSkills, ['Vue', 'React']);
  assert.deepEqual(a.missingSkills, []);
  assert.equal(a.seniorityFit, 'match');
  assert.equal(a.visaOutlook, 'unclear');
  assert.equal(a.locationFit, 'unclear');
  assert.equal(a.keywords.length, 25);
});

test('analysis: dashboard filters become SQL with parameters', () => {
  const params = [];
  const where = analysisFilterSql({ visa: 'ok', seniority: 'match', location: 'bogus', maxMissing: '2' }, params);
  assert.equal(where.length, 3);
  assert.match(where[0], new RegExp(`IN \\(${VISA_OK.map((v) => `'${v}'`).join(',')}\\)`));
  assert.deepEqual(params, ['match', 2]);
  const p2 = [];
  assert.deepEqual(analysisFilterSql({ visa: 'excluded', maxMissing: '-1' }, p2), ['s.visa_outlook = ?']);
  assert.deepEqual(p2, ['excluded']);
  assert.deepEqual(analysisFilterSql({ visa: "x' OR 1=1 --" }, []), []);
});

test('analysis: one-line summary for emails', () => {
  assert.equal(
    analysisSummaryLine({ visaOutlook: 'likely', locationFit: 'relocation', seniorityFit: 'match', missingSkills: ['AWS', 'Go'] }),
    'Sponsorship likely; relocation; missing: AWS, Go'
  );
  assert.equal(analysisSummaryLine({ visaOutlook: 'unclear', locationFit: 'remote_worldwide', seniorityFit: 'too_senior', missingSkills: [] }),
    'Remote worldwide; above your level; no missing skills');
  assert.equal(analysisSummaryLine(null), '');
});

// --- application kit -------------------------------------------------------------------------------

test('kit: keywords match across spelling variants but not inside other words', () => {
  const t = (k, text) => keywordPattern(k).test(text);
  assert.ok(t('NodeJS', 'Built with Node.js'));
  assert.ok(t('Node.js', 'NodeJS services'));
  assert.ok(t('nodejs', 'node js'));
  assert.ok(t('REST API', 'Designed REST APIs'));
  assert.ok(t('C#', 'C# and .NET'));
  assert.ok(t('CI/CD', 'CI/CD pipelines'));
  assert.ok(!t('Java', 'JavaScript'));
  assert.ok(!t('Go', 'Google'));
  assert.ok(!t('Next.js', 'next steps'));
  assert.equal(keywordPattern('  '), null);
});

test('kit: coverage counts the keywords the resume contains', () => {
  const cov = computeCoverage(['Vue.js', 'Kubernetes', 'GraphQL', 'Mentoring'], baseResume());
  assert.deepEqual(cov, { percent: 50, covered: ['Vue.js', 'GraphQL'], missing: ['Kubernetes', 'Mentoring'], total: 4 });
  assert.equal(computeCoverage([], baseResume()).percent, null);
  assert.deepEqual(cleanKeywords('Vue, React,\nvue, ' + 'x'.repeat(61)), ['Vue', 'React']);
});

test('prompts: what they say about the letter, for writing it again later', () => {
  assert.match(letterPart(DEFAULT_PROMPTS.full_score), /^Cover letter: 200-350 words/);
  const own = 'Score it from 0 to 100.\n\n## Cover letter\n\nIn German, at most 100 words.\nI live in {{homeCity}}.';
  assert.equal(letterPart(own), '## Cover letter\n\nIn German, at most 100 words.\nI live in {{homeCity}}.');
  assert.equal(letterPart('Score it from 0 to 100, and write a cover letter.'), letterPart(DEFAULT_PROMPTS.full_score), 'nothing to find: the shipped one');
});

test('prompts: tailoring asks for a letter only when a new one is wanted', () => {
  const job = { source: 'lever', title: 'Senior Vue Engineer', company: 'Acme', location: 'Remote', url: 'https://x', tags: [], description: 'Vue' };
  const prompt = (letter) => buildTailorPrompt({ resume: baseResume(), profile: profileWith(), template: DEFAULT_PROMPTS.tailor, job, letter });
  assert.doesNotMatch(prompt(''), /cover letter \(|coverLetter/i);
  const withLetter = prompt(letterPart('Score it.\n\nCover letter: in German. I live in {{homeCity}}.'));
  assert.match(withLetter, /HOW TO WRITE A NEW COVER LETTER[^\n]*:\nCover letter: in German\. I live in Cape Town\./);
  assert.match(withLetter, /And "coverLetter": the cover letter as a list of its paragraphs/);
  assert.match(withLetter, /WRITING RULES/);
  assert.doesNotMatch(withLetter, /Score it|\{\{/);
});

test('letters: the paragraphs of an answer become one text', () => {
  assert.equal(letterText(['Dear team,', ' I build things.\n', '', 'Sincerely,\nTest Person']), 'Dear team,\n\nI build things.\n\nSincerely,\nTest Person');
  assert.equal(letterText('Dear team,\n\nI build things.'), 'Dear team,\n\nI build things.', 'a model that answers with one text anyway');
  assert.equal(letterText(undefined), '');
  assert.equal(letterText([null, ' ']), '');
});

test('kit: a letter from before your profile last changed is replaced, unless you edited it', () => {
  const day = (n) => new Date(Date.UTC(2026, 11, n));
  const score = (changes) => ({
    cover_letter: 'Dear team', pro_cover_letter: null, scored_at: day(5), pro_scored_at: null, letter_written_at: null, profile_changed_at: day(7), ...changes,
  });
  assert.equal(isLetterOld(score()), true);
  assert.equal(isLetterOld(score({ scored_at: day(8) })), false, 'scored since');
  assert.equal(isLetterOld(score({ letter_written_at: day(8) })), false, 'written anew since');
  assert.equal(isLetterOld(score({ letter_written_at: day(6) })), true, 'and changed again after that');
  assert.equal(isLetterOld(score({ scored_at: day(8), letter_written_at: day(6) })), false, 'scored again after that');
  assert.equal(isLetterOld(score({ pro_cover_letter: 'Dear all', pro_scored_at: day(8) })), false, 'the second look wrote the one in use');
  assert.equal(isLetterOld(score({ profile_changed_at: null })), false, 'a profile that still follows the resume');
  assert.equal(isLetterOld(score({ cover_letter: null })), false, 'no letter');
  assert.equal(isLetterOld(undefined), false, 'no score');

  const kit = { coverLetter: 'Dear team', letterIsOld: true };
  assert.equal(replacesLetter('Dear team', kit), true);
  assert.equal(replacesLetter('Dear team, and hello', kit), false, 'edited');
  assert.equal(replacesLetter('Dear team', { ...kit, letterIsOld: false }), false);
});

test('kit: AI tailoring can reword and reorder, never invent', () => {
  const merged = mergeTailored(baseResume(), {
    summary: 'New summary for this role.',
    skills: [
      { category: 'backend', items: ['GraphQL'] },
      { category: 'frontend', items: ['React.js', 'Svelte'] },
      { category: 'made-up', items: ['Cobol'] },
    ],
    experience: [{ index: 0, highlights: ['Reworded one', ' ', 'Reworded two'] }, { index: 7, highlights: ['nowhere'] }],
  });
  assert.equal(merged.summary, 'New summary for this role.');
  assert.deepEqual(Object.keys(merged.skills), ['backend', 'frontend']);
  assert.deepEqual(merged.skills.backend, ['GraphQL', 'Node.js']);
  assert.deepEqual(merged.skills.frontend, ['React.js', 'Vue.js'], 'Svelte is not in the resume, so it is not added');
  assert.deepEqual(merged.experience[0], { ...baseResume().experience[0], highlights: ['Reworded one', 'Reworded two'] });
  assert.deepEqual(merged.experience[1], baseResume().experience[1]);
  assert.equal(merged.name, 'Test Person');
  assert.ok(!('preferences' in merged));
  assert.equal(mergeTailored(baseResume(), { summary: '' }).summary, 'Old summary.');
});

test('kit: an edited resume keeps identity, titles and dates from the base', () => {
  const edited = cleanKitResume({
    name: 'Someone Else',
    summary: '  Edited.  ',
    skills: { frontend: 'Vue, React', ' ': ['x'] },
    experience: [{ title: 'CTO', highlights: ['Edited bullet', '', '  Second  '] }],
  }, baseResume());
  assert.equal(edited.name, 'Test Person');
  assert.equal(edited.summary, 'Edited.');
  assert.deepEqual(edited.skills, { frontend: ['Vue', 'React'] });
  assert.equal(edited.experience[0].title, 'Senior Engineer');
  assert.deepEqual(edited.experience[0].highlights, ['Edited bullet', 'Second']);
  assert.deepEqual(edited.experience[1].highlights, ['Shipped features']);
  assert.equal(edited.education.length, 1);
});

test('pdf: characters the standard fonts cannot draw are replaced, not fatal', async () => {
  assert.equal(toWinAnsi('A → B ✓ Kyōto — “ok” • 🚀'), 'A -> B  Kyoto — “ok” • ');
  const resume = { ...baseResume(), summary: 'İstanbul → Kraków ✓ 🚀' };
  const pdf = await buildResumePdf({ resume, keywords: ['Vue.js'] });
  assert.equal(pdf.subarray(0, 5).toString(), '%PDF-');
});

test('pdf: a letter keeps its line breaks, so your name goes under the closing', () => {
  const font = { widthOfTextAtSize: (s) => s.length }; // every letter is 1 wide
  assert.deepEqual(wrapParagraphs('Dear team,\n\nI build things that last.\n\nSincerely,\nTest Person', font, 1, 14),
    ['Dear team,', '', 'I build things', 'that last.', '', 'Sincerely,', 'Test Person', '']);
});

// --- tracker ---------------------------------------------------------------------------------------

test('tracker: status changes set and clear follow-up reminders', () => {
  const now = new Date(2026, 11, 9, 22, 13);
  assert.deepEqual(followUpForStatus('applied', { now, days: 7 }), {
    followUpAt: new Date(2026, 11, 16),
    followUpNote: AUTO_FOLLOW_UP_NOTE,
  });
  const set = new Date(2026, 11, 20);
  const clear = { followUpAt: null, followUpNote: null };
  assert.equal(followUpForStatus('applied', { current: set, now, days: 7 }), null, 'an existing reminder stays');
  assert.equal(followUpForStatus('applied', { now, days: 0 }), null, '0 days turns it off');
  assert.deepEqual(followUpForStatus('interviewing', { current: set, currentNote: AUTO_FOLLOW_UP_NOTE }), clear);
  assert.deepEqual(followUpForStatus('interested', { current: set, currentNote: AUTO_FOLLOW_UP_NOTE }), clear,
    'undoing "applied" drops the automatic reminder');
  assert.equal(followUpForStatus('interested', { current: set, currentNote: 'apply by Friday' }), null, 'your own reminder stays');
  assert.equal(followUpForStatus('interviewing', { current: set, currentNote: 'Send a thank-you note' }), null);
  assert.deepEqual(followUpForStatus('rejected_by_employer', { current: set }), clear);
  assert.deepEqual(followUpForStatus('no_answer', { current: set }), clear);
  assert.deepEqual(followUpForStatus('new', { current: set }), clear);
  assert.equal(followUpForStatus('offer', { current: null }), null);
  assert.equal(followUpForStatus('interested', { current: null }), null);
});

test('tracker: follow-up dates and contacts are checked', () => {
  const d = parseFollowUpAt('2026-12-16');
  assert.deepEqual(d, new Date(2026, 11, 16), 'the whole day');
  assert.deepEqual(parseFollowUpAt('2026-12-16T10:30'), new Date(2026, 11, 16, 10, 30), 'with a time');
  assert.equal(parseFollowUpAt(''), null);
  assert.equal(parseFollowUpAt(null), null);
  for (const no of ['soon', 5, '2026-02-31', '2026-13-01', '2026-12-16Tnoon']) assert.throws(() => parseFollowUpAt(no), TrackerError, String(no));
  assert.throws(() => parseFollowUpAt('1900-01-01'), /out of range/);
  assert.deepEqual(cleanContact({ name: ' Jane Doe ', email: 'jane@example.com', url: 'linkedin.com/in/jane' }), {
    name: 'Jane Doe', role: null, email: 'jane@example.com', url: 'https://linkedin.com/in/jane', notes: null,
  });
  assert.throws(() => cleanContact({ name: '' }), /needs a name/);
  assert.throws(() => cleanContact({ name: 'Jane', email: 'not-an-email' }), /not an email/);
});

// --- filter: home-country rules from the profile --------------------------------------------------

test('filterJob: home-country rules come from the profile', () => {
  setActiveRules(compileRules(DEFAULT_FILTER_RULES));
  const job = { title: 'Senior Vue Engineer', company: 'Acme', description: 'Vue.js, Node.js and TypeScript web app.' };
  const verdict = (location, extra = {}, profile = profileWith()) => filterJob({ ...job, location, ...extra }, { profile });

  assert.equal(verdict('Cape Town, South Africa').keep, true);
  assert.equal(verdict('South Africa').keep, true);
  assert.equal(verdict('Durban, South Africa (Remote)').keep, true);
  assert.equal(verdict('Durban, South Africa').reason, 'South Africa job outside Cape Town: Durban, South Africa');
  assert.match(verdict('Johannesburg (Hybrid)').reason, /outside Cape Town/, 'hybrid in another city still means moving');
  assert.equal(verdict('Berlin, Germany', { visaSignal: 'no_sponsorship' }).reason,
    'JD excludes visa sponsorship and role is not South Africa-based');
  assert.equal(verdict('Cape Town', { visaSignal: 'no_sponsorship' }).keep, true);

  const egypt = validateProfile({ homeCountry: 'Egypt', homeCountryCities: 'Cairo, Alexandria, Giza', onsiteCities: 'Cairo' });
  assert.equal(verdict('Alexandria, Egypt', {}, egypt).reason, 'Egypt job outside Cairo: Alexandria, Egypt');
  assert.equal(verdict('Cairo, Egypt', {}, egypt).keep, true);
  assert.equal(verdict('Durban, South Africa', {}, egypt).keep, true, "another country's cities are not special");
  assert.match(verdict('Cape Town, South Africa', { visaSignal: 'no_sponsorship' }, egypt).reason, /not Egypt-based/);

  const turkiye = validateProfile({ homeCountry: 'Türkiye', homeCountryCities: 'İstanbul, Ankara, İzmir', onsiteCities: 'İstanbul' });
  assert.match(verdict('Ankara, Turkiye', {}, turkiye).reason, /Türkiye job outside İstanbul/, 'accents are ignored');
  assert.equal(verdict('Istanbul, Türkiye', {}, turkiye).keep, true);

  assert.equal(verdict('Berlin, Germany', { visaSignal: 'no_sponsorship' }, profileWith({ needsVisaAbroad: false })).keep, true);
  assert.equal(verdict('Durban, South Africa', {}, profileWith({ onsiteCities: [] })).keep, true, 'no onsite cities: any city');
});

test("filterJob: a posting doesn't have to spell out the home country", () => {
  setActiveRules(compileRules(DEFAULT_FILTER_RULES));
  const keeps = (homeCountry, location, description = 'Vue.js, Node.js and TypeScript web app.') => filterJob(
    { title: 'Senior Vue Engineer', company: 'Acme', description, location, visaSignal: 'no_sponsorship' }, { profile: validateProfile({ homeCountry }) },
  ).keep;
  for (const location of ['San Francisco, CA', 'Remote (US)', 'US Remote', 'Austin, Texas', 'USA']) assert.equal(keeps('US', location), true, location);
  for (const location of ['London', 'Leeds, UK', 'England']) assert.equal(keeps('United Kingdom', location), true, location);
  assert.equal(keeps('United States', 'Berlin, Germany', 'Join us and build a Vue web app.'), false, '"us" is not the US');
  assert.equal(keeps('France', 'Berlin, Germany', 'A nice team building a Vue web app.'), false, '"nice" is not Nice');
  assert.equal(keeps('United States', 'Barcelona, Catalonia'), false, '", CA" is a whole word');
  // A country that isn't in the list goes by its own name.
  assert.equal(keeps('Kenya', 'Nairobi, Kenya'), true);
  assert.equal(keeps('Kenya', 'Nairobi'), false);
});
