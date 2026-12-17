import { describe, expect, test } from 'vitest';
import {
  addDays, buildBookmarklet, companyName, eventNote, eventText, followUpText, isGone, jobFacts, payText, placeText, postedWhen, postingBlocks, postingText, shortPlace, siteName, sourceName, stageOf,
  theirTime, toDateInput, unbroken, visaIsFine, visaText,
} from './format.js';

describe('where a job stands', () => {
  test('a job you have not applied to is Ready once it has a letter and resume', () => {
    expect(stageOf({ applicationStatus: 'new' })).toBe('found');
    expect(stageOf({ applicationStatus: 'interested', hasKit: true })).toBe('ready');
    expect(stageOf({ status: 'new', kit: {} })).toBe('ready');
    expect(stageOf({})).toBe('found');
  });

  test('after that its status decides, and what is over is Closed', () => {
    expect(stageOf({ applicationStatus: 'applied', hasKit: true })).toBe('applied');
    expect(stageOf({ applicationStatus: 'offer' })).toBe('offer');
    expect(stageOf({ applicationStatus: 'rejected_by_employer' })).toBe('closed');
    expect(stageOf({ applicationStatus: 'no_answer' })).toBe('closed');
    expect(stageOf({ applicationStatus: 'skipped', hasKit: true })).toBe('closed');
  });
});

describe('dates', () => {
  test('for date inputs', () => {
    expect(toDateInput(new Date(2026, 11, 9, 23, 30))).toBe('2026-12-09');
    expect(toDateInput(null)).toBe('');
    expect(addDays(3, new Date(2026, 11, 30))).toBe('2027-01-02');
  });

  test('a follow-up says how near or how late it is', () => {
    const now = new Date(2026, 11, 9, 15, 0);
    const on = (day, hour = 9) => followUpText(new Date(2026, 11, day, hour), now);
    expect(followUpText(null, now)).toBe('');
    expect(on(7)).toBe('Follow-up 2 days late');
    expect(on(8)).toBe('Follow-up was due yesterday');
    expect(on(9)).toBe('Follow up today');
    expect(on(10)).toBe('Follow up tomorrow');
    expect(on(17)).toMatch(/^Follow up Thu,? 17 Dec$/);
  });

  test('when a job was posted, or found when it does not say', () => {
    const now = new Date(2026, 11, 9, 15, 0);
    const posted = (day, hour = 9) => postedWhen({ postedAt: new Date(2026, 11, day, hour), firstSeenAt: new Date(2026, 11, 9) }, now);
    expect(posted(9)).toBe('posted today');
    expect(posted(8, 23)).toBe('posted yesterday');
    expect(posted(5)).toBe('posted 4 days ago');
    expect(posted(-11)).toBe('posted 2 weeks ago');
    expect(postedWhen({ firstSeenAt: new Date(2026, 11, 7) }, now)).toBe('found 2 days ago');
    expect(postedWhen({}, now)).toBe('');
  });

  test('what time it is where they are', () => {
    const now = new Date('2026-12-11T04:06:00Z'); // 09:06 in Karachi
    expect(theirTime('Europe/Amsterdam', now, 'Asia/Karachi')).toBe('Friday 05:06, 4 hours behind you');
    expect(theirTime('America/Los_Angeles', now, 'Asia/Karachi')).toBe('Thursday 20:06, 13 hours behind you');
    expect(theirTime('Asia/Kolkata', now, 'Asia/Karachi')).toBe('Friday 09:36, ½ hour ahead of you');
    expect(theirTime('Asia/Tashkent', now, 'Asia/Karachi')).toBe('Friday 09:06, the same as yours');
  });
});

describe('a job in words', () => {
  test('the place, with how you would work there unless it says so already', () => {
    expect(placeText({ location: 'Lisbon, Portugal', workMode: 'hybrid' })).toBe('Lisbon, Portugal, hybrid');
    expect(placeText({ location: 'Berlin, Germany (Hybrid)', workMode: 'hybrid' })).toBe('Berlin, Germany (Hybrid)');
    expect(placeText({ location: 'Leeds (On-site)', workMode: 'onsite' })).toBe('Leeds (On-site)');
    expect(placeText({ location: 'Remote (Worldwide)', workMode: 'remote' })).toBe('Remote (Worldwide)');
    expect(placeText({ location: '', workMode: 'onsite' })).toBe('On site');
    expect(placeText({})).toBe('');
    expect(companyName({ company: null })).toBe('Unknown company');
  });

  test('the visa, by what is known about it', () => {
    expect(visaText({ analysis: { visaOutlook: 'offered' } })).toBe('Sponsorship offered');
    expect(visaText({ visaOutlook: 'not_needed' })).toBe('No visa needed'); // a block on the map has no breakdown
    expect(visaText({ visaSignal: 'no_sponsorship' })).toBe('No sponsorship');
    expect(visaText({ visaOutlook: 'unclear' })).toBe('');
    expect(visaText({})).toBe('');
  });

  test('pay is said in the currency of the posting', () => {
    const say = (min, max, currency) => payText({ min, max, currency });
    expect(say(75000, 90000, 'EUR')).toBe('€75k to €90k');
    expect(say(11000000, 11500000, 'JPY')).toBe('¥11m to ¥11.5m');
    expect(say(92500, 92500, 'GBP')).toBe('£92.5k');
    expect(say(850000, 980000, 'NOK')).toMatch(/^NOK.850k to NOK.980k$/);
    expect(payText(null)).toBe('');
  });

  test('a block on the map has room for the city', () => {
    const say = (location, workMode) => shortPlace({ location, workMode });
    expect(say('Amsterdam, Netherlands', 'hybrid')).toBe('Amsterdam, hybrid');
    expect(say('Cape Town, South Africa (Hybrid)', 'hybrid')).toBe('Cape Town, hybrid');
    expect(say('Singapore', 'onsite')).toBe('Singapore, on site');
    expect(say('Remote (Worldwide)', 'remote')).toBe('Remote, worldwide');
    expect(say('Remote - Europe', 'remote')).toBe('Remote, Europe');
    expect(say('Remote', 'remote')).toBe('Remote');
    expect(say('Worldwide', 'remote')).toBe('Remote, worldwide');
    expect(say('Berlin, Germany; Munich, Germany', null)).toBe('Berlin and more');
    expect(say('Hybrid - London', 'hybrid')).toBe('Hybrid - London');
    expect(say('', 'remote')).toBe('Remote');
    expect(say('', null)).toBe('');
  });

  test('when a visa is no problem', () => {
    expect(visaIsFine({ visaOutlook: 'not_needed' })).toBe(true);
    expect(visaIsFine({ visaOutlook: 'offered' })).toBe(true);
    expect(visaIsFine({ visaOutlook: 'likely' })).toBe(false); // only a guess
    expect(visaIsFine({ visaOutlook: 'unlikely', sponsors: [{ found: 'same', licence: true }] })).toBe(true);
    expect(visaIsFine({ visaOutlook: 'likely', sponsors: [{ found: 'none', licence: true }] })).toBe(false);
  });

  test('what a source is called', () => {
    expect(sourceName('linkedin_alerts')).toBe('LinkedIn alerts');
    expect(siteName('linkedin_alerts')).toBe('LinkedIn'); // the site is the same either way
    expect([sourceName('indeed_alerts'), siteName('indeed_alerts')]).toEqual(['Indeed alerts', 'Indeed']);
    expect(siteName('weworkremotely')).toBe('We Work Remotely');
    expect(sourceName('a-new-one')).toBe('a-new-one');
  });

  const long = 'x'.repeat(400);
  const textsOf = (job, options) => Object.fromEntries(jobFacts(job, options).map((f) => [f.name, f.lines.map((l) => l.text)]));

  test('what decides whether it could work for you', () => {
    const analysis = {
      visaOutlook: 'not_needed', locationFit: 'region_locked', seniorityFit: 'too_senior', redFlags: ['Asks for 24/7 on-call'],
      matchedSkills: ['Vue', 'Node.js'], missingSkills: ['Kubernetes', 'Go'],
    };
    expect(textsOf({ description: long, analysis })).toEqual({
      Visa: ['No visa needed.'], 'You have': ['Vue, Node.js'], 'You lack': ['Kubernetes, Go'],
      'Look out': ['Region-locked remote.', 'Above your level.', 'Asks for 24/7 on-call.'],
    });
    expect(textsOf({ description: long, analysis: { matchedSkills: ['Vue'], missingSkills: [], visaOutlook: 'unclear' } })).toEqual({
      Visa: ["The posting doesn't say."], 'You have': ['Vue'], 'You lack': ['Nothing they ask for.'],
    });
    const lack = (a) => textsOf({ description: long, analysis: { matchedSkills: ['Vue'], ...a } })['You lack'][0];
    expect(lack({ missingSkills: ['Go'], niceToHave: ['Kafka', 'Rust'] })).toBe('Go. Nice to have: Kafka, Rust.');
    expect(lack({ missingSkills: [], niceToHave: ['Kafka'] })).toBe('Nothing they require. Nice to have: Kafka.');
    expect(textsOf({ description: 'Short.' })).toEqual({ 'Look out': ['The posting says very little.'] });
    expect(textsOf({ description: '', needsText: true })).toEqual({}); // its panel asks for the text instead
  });

  test('a letter that owns up to what you lack', () => {
    const job = { description: long, analysis: { matchedSkills: ['Vue'], missingSkills: ['Kubernetes', 'Go'] } };
    const lacks = (...said) => textsOf(job, { saysSo: (s) => said.includes(s) })['You lack'][0];
    expect(lacks('Kubernetes', 'Go')).toBe('Kubernetes, Go. The letter says so.');
    expect(lacks('Go')).toBe('Kubernetes, Go. The letter mentions Go.');
  });

  test('an official sponsor list counts more than the guess of the AI', () => {
    const uk = { found: 'same', licence: true, short: 'Can sponsor a visa', text: "Can sponsor a visa: Quay Ltd (Leeds) is on the UK's list", page: 'https://uk.example' };
    const job = (outlook, ...sponsors) => ({ description: long, analysis: { visaOutlook: outlook }, sponsors });
    const visa = (j) => jobFacts(j).find((f) => f.name === 'Visa').lines;
    expect(visaText(job('unlikely', uk))).toBe('Can sponsor a visa');
    expect(visa(job('unlikely', uk))).toEqual([{ text: "Can sponsor a visa. Quay Ltd (Leeds) is on the UK's list.", list: uk.page }]);
    expect(visa({ description: long, sponsors: [uk] })).toHaveLength(1); // without a full score

    // What the posting itself offers comes first.
    expect(visaText(job('offered', uk))).toBe('Sponsorship offered');
    expect(visa(job('offered', uk)).map((l) => l.text)).toEqual(['Sponsorship offered.', "Can sponsor a visa. Quay Ltd (Leeds) is on the UK's list."]);
    expect(visaText({ visaSignal: 'sponsors_visa', sponsors: [{ ...uk, found: 'none', short: 'Not a listed visa sponsor' }] })).toBe('Sponsors visas');

    // Without a licence they can't sponsor. Without a permit so far they may still, so the guess stays.
    const off = { ...uk, found: 'none', short: 'Not a listed visa sponsor', text: "Not on the UK's list" };
    expect(visaText(job('likely', off))).toBe('Not a listed visa sponsor');
    expect(visa(job('likely', off))).toEqual([{ text: "Not on the UK's list.", list: uk.page }]);
    const us = { found: 'none', licence: false, short: '', text: 'No new H-1B hires approved under this name', page: 'https://us.example' };
    expect(visaText(job('likely', us))).toBe('Sponsorship likely');
    expect(visa(job('likely', us)).map((l) => l.text)).toEqual(['Sponsorship likely.', 'No new H-1B hires approved under this name.']);
  });

  test('what the postings say counts until you have applied', () => {
    const posting = { state: 'gone', short: 'No longer open', lines: [{ text: "Gone from Quay's own site", url: null }, { text: 'The same job is open in Dublin', url: 'https://quay.example/2' }] };
    expect([postingText({ status: 'new', posting }), isGone({ status: 'new', posting })]).toEqual(['No longer open', true]);
    expect([postingText({ status: 'applied', posting }), isGone({ status: 'applied', posting })]).toEqual(['', false]);
    expect(isGone({ status: 'new', posting: { state: 'doubt', short: 'Keeps coming back' } })).toBe(false);
    expect(postingText({ status: 'new', posting: { state: 'open', short: '' } })).toBe('');
    expect(jobFacts({ description: long, posting }).find((f) => f.name === 'Posting').lines)
      .toEqual([{ text: "Gone from Quay's own site.", page: null }, { text: 'The same job is open in Dublin.', page: 'https://quay.example/2' }]);
    expect(jobFacts({ description: long }).some((f) => f.name === 'Posting')).toBe(false);
  });

  test('who is behind the job, with a link to where it says so', () => {
    const employer = { hires: 'yes', known: true, company: [{ text: 'Has a careers page of its own', url: 'https://quay.example' }], remote: [{ text: 'Hires worldwide: all 2 remote jobs Navlen has seen are open to anyone' }] };
    const facts = jobFacts({ description: long, employer });
    expect(facts.find((f) => f.name === 'Company').lines).toEqual([{ text: 'Has a careers page of its own.', page: 'https://quay.example' }]);
    expect(facts.find((f) => f.name === 'Remote').lines[0].text).toBe('Hires worldwide: all 2 remote jobs Navlen has seen are open to anyone.');
    const list = { text: '"Quay B.V." is on an official list of employers in the Netherlands', url: 'https://nl.example' };
    const sponsors = [{ found: 'same', licence: true, short: 'Can sponsor a visa', text: 'Can sponsor a visa: Quay B.V. is on the Dutch list', page: list.url }];
    const company = (more) => jobFacts({ description: long, employer: { company: [list], remote: [] }, ...more }).find((f) => f.name === 'Company');
    expect(company()?.lines).toHaveLength(1);
    expect(company({ sponsors })).toBeUndefined(); // the visa line says it already
    expect(jobFacts({ description: long, employer: null }).some((f) => ['Company', 'Remote'].includes(f.name))).toBe(false);
  });

  test('a hyphenated word stays on one line of a headline', () => {
    expect(unbroken('Senior Full-Stack Engineer')).toBe('Senior Full⁠-⁠Stack Engineer');
    expect(unbroken('Engineer - Payments')).toBe('Engineer - Payments');
    expect(unbroken('JavaScript/TypeScript')).toBe('JavaScript/\u200bTypeScript');
    expect(unbroken(null)).toBe('');
  });
});

test('a posting becomes headings, text and lists', () => {
  const text = "We make software.\n\nWhat you'll do:\n- Build it\n• Run it\n\nYou have shipped products before.\n\nBenefits";
  expect(postingBlocks(text)).toEqual([
    { type: 'text', text: 'We make software.' },
    { type: 'head', text: "What you'll do" },
    { type: 'list', items: ['Build it', 'Run it'] },
    { type: 'text', text: 'You have shipped products before.' },
    { type: 'text', text: 'Benefits' }, // nothing follows it, so it heads nothing
  ]);
  expect(postingBlocks(null)).toEqual([]);
});

describe('events', () => {
  test('what happened', () => {
    expect(eventText('status:applied')).toBe('You applied');
    expect(eventText('status:interviewing')).toBe('Moved to Interviewing');
    expect(eventText('status:interviewing', 'auto-set from inbox sync')).toBe('Moved to Interviewing after their email');
    expect(eventText('status:rejected_by_employer', 'auto-set from inbox sync')).toBe('Moved to Closed after their email');
    expect(eventText('kit:auto', 'Kit built automatically (score 88)')).toBe('Application written');
    expect(eventText('interview_invite')).toBe('An email invites you to interview');
    expect(eventText('something_new')).toBe('something new');
  });

  test("the notes add the email's subject or the score, not the server's own markers", () => {
    expect(eventNote('Interview invitation: Senior Engineer')).toBe('Interview invitation: Senior Engineer');
    expect(eventNote('Kit built automatically (score 88)')).toBe('It scored 88');
    expect(eventNote('auto-set from inbox sync')).toBe('');
    expect(eventNote('bulk action')).toBe('');
    expect(eventNote(null)).toBe('');
  });
});

test('the bookmarklet calls the API on 127.0.0.1 with the job and its key', () => {
  const href = buildBookmarklet(12, 'k3y');
  expect(href.startsWith('javascript:')).toBe(true);
  const js = decodeURIComponent(href.slice('javascript:'.length));
  expect(js).toContain('window.__NAVLEN_API__="http://127.0.0.1:3001"');
  expect(js).toContain('window.__NAVLEN_JOB_ID__=12');
  expect(js).toContain('window.__NAVLEN_KEY__="k3y"');
  expect(js).toContain('"http://127.0.0.1:3001"+\'/bookmarklet.js?t=\'');
});
