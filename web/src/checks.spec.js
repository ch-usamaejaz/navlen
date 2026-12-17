// What the letter's own words give you to check.
import { describe, expect, test } from 'vitest';
import { countText, hasKept, letterChecks, markedLetter, mentions, resumeChecks, rewordedCount, sentencesOf, withLine, withoutCheck } from './checks.js';

const letter = `Dear Kadijk team,

I build the Node.js services behind payouts, 2 million transactions a month at 99.95% uptime. 400 people use the dashboard.

You ask for Kubernetes. I've worked with containers for years, but someone else ran the cluster, so I'd be learning that part with you.

I live in Cape Town and would move to Amsterdam for this role. I could start in March.

Kind regards,
Sam Rivera`;
const own = { summary: 'Nine years of Vue 3', experience: [{ highlights: ['Payouts: 2 million transactions a month at 99.95% uptime'] }] };
const said = (parts) => letterChecks(parts).map((c) => [c.title, c.text]);

describe('what to check in a letter', () => {
  test('a skill you lack, a figure your resume does not have, and what it promises', () => {
    expect(said({ letter, own, missing: ['Kubernetes'] })).toEqual([
      ['“400” isn\'t on your resume.', 'Is that right?'],
      ["Kubernetes isn't on your resume.", 'The letter says so openly.'],
      ['Moving to Amsterdam, from March.', 'Taken from your profile. Still right?'],
    ]);
  });

  test('a figure that comes from the posting is theirs, and "Vue 3" is no figure', () => {
    expect(said({ letter: 'Your 60 warehouses pack by the minute. I know Vue 3.', posting: 'People in 60 warehouses pack by our screens.' })).toEqual([]);
    expect(said({ letter: 'Costs fell by 8%.' })[0][0]).toBe('“8%” isn\'t on your resume.');
    expect(said({ letter: 'We moved 1,500 orders a day.', own: { summary: '1500 orders' } })).toEqual([]);
  });

  test('a letter that only names the skill says so', () => {
    expect(said({ letter: 'I use Kafka every day.', missing: ['Kafka'] })).toEqual([["Kafka isn't on your resume.", 'Make sure what the letter says about it is true.']]);
    expect(said({ letter: "You ask for Go and Rust. I haven't used either at work.", missing: ['Go', 'Rust'] })).toEqual([["Go and Rust aren't on your resume.", 'The letter says so openly.']]);
  });

  test('a skill that only the server knows is missing counts where the letter speaks about you', () => {
    const notYours = [{ name: 'Kubernetes', said: 'k8s' }, { name: 'Go', said: 'Go' }];
    expect(said({ letter: 'Your team runs k8s. Go is what you write.', notYours })).toEqual([]);
    expect(said({ letter: 'I run k8s every day, and go home at five.', notYours })).toEqual([["Kubernetes isn't on your resume.", 'Make sure what the letter says about it is true.']]);
    expect(said({ letter: 'My backends use Express rather than Go.', notYours })).toEqual([["Go isn't on your resume.", 'The letter says so openly.']]);
    expect(said({ letter: 'I run Kubernetes.', missing: ['Kubernetes (EKS)'], notYours: [{ name: 'Kubernetes', said: 'Kubernetes' }] }), 'once, whoever found it').toHaveLength(1);
  });

  test('praise your resume does not have comes last, and only about you', () => {
    expect(said({ letter: 'I bring proven, extensive experience. You have a proven product.', own })).toEqual([['“proven” and “extensive” are praise.', "Your resume doesn't say it of you."]]);
    expect(said({ letter: 'I am an expert in payouts.', own: { summary: 'An expert in payouts' } })).toEqual([]);
  });

  test('what you kept is not asked about again, until it is written anew', () => {
    const all = letterChecks({ letter, own, missing: ['Kubernetes'] });
    const left = letterChecks({ letter, own, missing: ['Kubernetes'], kept: [all[0].line] });
    expect(left.map((c) => [c.n, c.title])).toEqual([[1, "Kubernetes isn't on your resume."], [2, 'Moving to Amsterdam, from March.']]);
    expect(letterChecks({ letter: letter.replace('400 people', '400 merchants'), own, missing: ['Kubernetes'], kept: [all[0].line] })).toHaveLength(3);
  });

  test('cutting what a check is about leaves the rest of the letter as it was', () => {
    const [figure, skill] = letterChecks({ letter, own, missing: ['Kubernetes'] });
    expect(withoutCheck(letter, figure)).toBe(letter.replace(' 400 people use the dashboard.', ''));
    expect(withoutCheck(letter, skill).split('\n\n')).toHaveLength(4); // the paragraph had nothing else
    expect(withoutCheck('I know Vue. I run Go. I like tea.', { at: 0, start: 12, end: 21 })).toBe('I know Vue. I like tea.');
  });

  test('visas and dates', () => {
    expect(said({ letter: 'I live in Cape Town and would need visa sponsorship to work in London.' })[0][0]).toBe('Your visa.');
    expect(said({ letter: "I'd move to The Hague and could start within two months." })[0][0]).toBe('Moving to The Hague, starting within two months.');
    expect(said({ letter: 'A home battery that starts in time costs less.' })).toEqual([]);
    expect(said({ letter: null })).toEqual([]);
  });

  test('the sentences are marked in the letter, with the number of the check', () => {
    const checks = letterChecks({ letter, own, missing: ['Kubernetes'] });
    const marked = markedLetter(letter, checks);
    expect(marked[2]).toEqual([{ text: "You ask for Kubernetes. I've worked with containers for years, but someone else ran the cluster, so I'd be learning that part with you.", n: 2 }]);
    expect(marked[1]).toEqual([{ text: 'I build the Node.js services behind payouts, 2 million transactions a month at 99.95% uptime. ' }, { text: '400 people use the dashboard.', n: 1 }]);
    expect(marked.map((parts) => parts.map((p) => p.text).join('')).join('\n\n')).toBe(letter);
  });
});

describe('what to check in a tailored resume', () => {
  const mine = {
    summary: 'Engineer with 9 years in payments.',
    experience: [
      { company: 'Tidewell Pay', title: 'Senior Engineer', highlights: ['Built the payout services, 2 million transactions a month.', 'Rebuilt the dashboard in Vue 3.'] },
      { company: 'Orchardline', title: 'Engineer', highlights: ['Shipped a GraphQL API for 300,000 shoppers.'] },
    ],
  };
  const resume = {
    summary: 'Accomplished engineer with 9 years in payments.',
    experience: [
      { company: 'Tidewell Pay', title: 'Senior Engineer', highlights: ['Led the payout services, 2 million transactions a month, 40% faster.', 'Rebuilt the dashboard with Vue 3 and GraphQL.', 'Rebuilt our dashboard in Vue 3.'] },
      { company: 'Orchardline', title: 'Engineer', highlights: ['Shipped a GraphQL API on Kubernetes for 300,000 shoppers.', 'Shipped 12 apps.'] },
    ],
  };
  const reworded = {
    summary: { mine: mine.summary, skills: [] },
    experience: [
      [{ mine: 'Built the payout services, 2 million transactions a month.', skills: [] }, { mine: 'Rebuilt the dashboard in Vue 3.', skills: [{ name: 'GraphQL', said: 'GraphQL', at: ['Orchardline'] }] }, { mine: 'Rebuilt the dashboard in Vue 3.', skills: [] }],
      [{ mine: 'Shipped a GraphQL API for 300,000 shoppers.', skills: [{ name: 'Kubernetes', said: 'Kubernetes', at: null }] }, { mine: null, skills: [{ name: 'Docker', said: 'Docker', at: [] }] }],
    ],
  };
  const checks = resumeChecks({ resume, own: mine, reworded });

  test('only the lines that say more than yours, the worst first in each', () => {
    expect(checks.map((c) => [c.n, c.role, c.at, c.title, c.text])).toEqual([
      [1, null, 0, "“Accomplished” is praise your resume doesn't have.", ''],
      [2, 0, 0, "“40%” isn't on your resume.", '“Led” is a bigger word than yours.'],
      [3, 0, 1, 'You list GraphQL for Orchardline, not for Tidewell Pay.', ''],
      [4, 1, 0, "Kubernetes isn't on your resume.", ''],
      [5, 1, 1, "“12” isn't on your resume.", 'You list Docker among your skills, not for Orchardline.'],
    ]);
    expect(checks.map((c) => c.mine).slice(1, 3)).toEqual(['Built the payout services, 2 million transactions a month.', 'Rebuilt the dashboard in Vue 3.']);
  });

  test('a number from another job, and a word you use yourself', () => {
    const moved = { ...resume, summary: mine.summary, experience: [{ ...resume.experience[0], highlights: ['Built payouts for 300,000 shoppers.'] }] };
    const one = { summary: null, experience: [[{ mine: null, skills: [] }]] };
    expect(resumeChecks({ resume: moved, own: mine, reworded: one }).map((c) => c.title)).toEqual(['Your resume says “300,000” somewhere else, not for Tidewell Pay.']);
    const led = { ...mine, experience: [{ ...mine.experience[0], highlights: ['I lead the payouts.'] }] };
    expect(resumeChecks({ resume: { experience: [{ highlights: ['Led the payouts.'] }] }, own: led, reworded: one })).toEqual([]);
  });

  test('kept lines are left out, and without a comparison there is nothing to say', () => {
    expect(resumeChecks({ resume, own: mine, reworded, kept: [resume.summary, 'Shipped 12 apps.'] }).map((c) => c.n)).toEqual([1, 2, 3]);
    expect([resumeChecks({ resume: null }), resumeChecks({ resume, own: mine, reworded: null })]).toEqual([[], []]);
  });

  test('whether something you kept is in this paper', () => {
    expect([hasKept(resume, ['Shipped 12 apps.']), hasKept('I know  Vue.\n\nBye', ['I know Vue.']), hasKept(mine, ['Shipped 12 apps.']), hasKept(null, ['x']), hasKept(mine)]).toEqual([true, true, false, false, false]);
  });

  test('your own line back in its place, or no line at all', () => {
    const [summary, first] = checks;
    expect(withLine(resume, summary, summary.mine).summary).toBe(mine.summary);
    expect(withLine(resume, first, first.mine).experience[0].highlights).toEqual([first.mine, ...resume.experience[0].highlights.slice(1)]);
    const cut = withLine(resume, first, null);
    expect(cut.experience[0].highlights).toEqual(resume.experience[0].highlights.slice(1));
    expect([cut.experience[1], resume.experience[0].highlights.length]).toEqual([resume.experience[1], 3]); // the rest, and the original, stay
  });
});

test('sentences keep "Node.js" together', () => {
  expect(sentencesOf(' I use Node.js daily.  And Vue 3. ').map((s) => [s.text, s.start])).toEqual([['I use Node.js daily.', 1], ['And Vue 3.', 23]]);
});

test('small numbers are words', () => {
  expect([1, 2, 12].map((n) => countText(n, 'thing to check', 'things to check'))).toEqual(['One thing to check', 'Two things to check', '12 things to check']);
});

test('the lines of a resume that were written for the job', () => {
  expect(rewordedCount({ summary: { mine: 'a' }, experience: [[{ mine: 'b' }, null], []] })).toBe(2);
  expect(rewordedCount(null)).toBe(0);
  expect([mentions('We run Kubernetes', 'kubernetes'), mentions('Goal', 'Go'), mentions(null, 'Go')]).toEqual([true, false, false]);
});
