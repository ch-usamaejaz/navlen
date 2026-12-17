// Can you back it up? A tailored resume and a letter next to your own resume.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateProfile } from '../src/candidate.js';
import { compareResume, skillsNotYours } from '../src/claims.js';
import { gapsIn } from '../src/gaps.js';
import { buildFullPrompt, buildTailorPrompt } from '../src/gemini.js';
import { mergeTailored } from '../src/kit.js';
import { DEFAULT_PROMPTS } from '../src/prompts.js';

const own = {
  name: 'Sam Rivera', summary: 'Engineer with 9 years in payments.', preferences: { secret: 'Haskell' },
  skills: { backend: ['Node.js', 'GraphQL'], devops: ['Docker', 'GitHub Actions'], soft: ['Mentoring', 'Letterpress printing'] },
  experience: [
    { title: 'Senior Engineer', company: 'Tidewell Pay', keywords: ['PostgreSQL'], highlights: ['Built the payout services in TypeScript, 2 million transactions a month.', 'Rebuilt the dashboard in Vue 3.'] },
    { title: 'Engineer', company: 'Orchardline', highlights: ['Shipped a GraphQL API for 300,000 shoppers.', 'Mentored three juniors.'] },
  ],
};
const tailored = (highlights, summary = own.summary) => mergeTailored(own, { summary, experience: highlights.map((h, index) => ({ index, highlights: h })) });
const skillsOf = (line, role = 0) => compareResume(own, tailored(role ? [['x'], [line]] : [[line]])).experience[role][0].skills.map((s) => [s.name, s.at]);

test('a line that is yours is nothing to look at, wherever it went', () => {
  const same = compareResume(own, tailored([['Rebuilt the  dashboard in Vue 3.', 'Built the payout services in TypeScript, 2 million transactions a month.']]));
  assert.deepEqual(same, { summary: null, experience: [[null, null], [null, null]] });
  assert.deepEqual(compareResume(own, null), { summary: { mine: null, skills: [] }, experience: [] });
});

test('a reworded line comes with your own one, from the same job', () => {
  const { experience: [lines] } = compareResume(own, tailored([['Rebuilt our dashboard with Vue 3.', 'Payout services in TypeScript, at 2 million transactions.', 'Wrote a cookbook.']]));
  assert.deepEqual(lines.map((l) => l.mine), [own.experience[0].highlights[1], own.experience[0].highlights[0], null]);
});

test('a skill you list for another job, only among your skills, or nowhere', () => {
  assert.deepEqual(skillsOf('Built payouts with GraphQL and Docker on k8s.'), [['GraphQL', ['Orchardline']], ['Docker', []], ['Kubernetes', null]]);
  assert.deepEqual(skillsOf('Rebuilt the dashboard, with letterpress printing.'), [['Letterpress printing', []]], 'any trade, from your own list');
});

test("what a job's own keywords, another form or a related skill back up is fine", () => {
  assert.deepEqual(skillsOf('Built payouts on Postgres.'), [], 'the keywords of that job');
  assert.deepEqual(skillsOf('Built payouts in JavaScript.'), [], 'TypeScript is JavaScript');
  assert.deepEqual(skillsOf('Mentoring juniors at work.', 1), [], 'mentored');
  assert.deepEqual(skillsOf('Mentoring juniors at work.'), [['Mentoring', ['Orchardline']]]);
});

test('the summary may use anything your resume has', () => {
  const summary = (text) => compareResume(own, tailored([], text)).summary.skills.map((s) => s.name);
  assert.deepEqual(summary('Engineer in payments: Vue, GraphQL, Docker and CI/CD.'), []);
  assert.deepEqual(summary('Engineer in payments: Vue and Haskell.'), ['Haskell'], 'the preferences are no experience');
});

test('the skills a letter names that are not yours', () => {
  assert.deepEqual(skillsNotYours('I use k8s, GraphQL and Vue.js.', own), [{ name: 'Kubernetes', said: 'k8s' }]);
  assert.deepEqual(skillsNotYours('Dear Vercel team, I go to work by bike.', own, 'Vercel'), []);
  assert.deepEqual(skillsNotYours(null, own), []);
});

test('what a posting asks for that you lack: a framework brings its language with it', () => {
  const laravel = { ...own, skills: { backend: ['Laravel'] } };
  const job = { title: 'PHP Engineer', company: 'Temporal', description: 'PHP 8 and NestJS, with Temporal. Kubernetes is a plus.' };
  assert.deepEqual(gapsIn(job, laravel), { names: ['NestJS', 'Kubernetes'], required: ['NestJS'] });
  assert.deepEqual(gapsIn(job, own).names, ['PHP', 'NestJS', 'Kubernetes']);
  assert.deepEqual(gapsIn({ title: null, description: null }, own), { names: [], required: [] });
});

test('a letter is told what you lack, and to say so', () => {
  const job = { title: 'Engineer', company: 'Acme', location: 'Berlin', description: 'We use Vue, NestJS and Kubernetes.', source: 'greenhouse' };
  const common = { resume: own, profile: validateProfile({ homeCountry: 'South Africa', homeCity: 'Cape Town', homeCountryCities: ['Cape Town'], onsiteCities: ['Cape Town'] }) };
  const full = (j) => buildFullPrompt({ ...common, template: DEFAULT_PROMPTS.full_score, job: j });
  const tailor = (letter) => buildTailorPrompt({ ...common, template: DEFAULT_PROMPTS.tailor, job, letter });
  assert.match(full(job), /the resume doesn't show them: NestJS, Kubernetes\. Never say or suggest/);
  assert.match(tailor('Write to them.'), /the resume doesn't show them: NestJS, Kubernetes\./);
  assert.doesNotMatch(tailor(''), /doesn't show them/, 'no letter, no gap to own up to');
  assert.doesNotMatch(full({ ...job, description: 'We use Vue.' }), /doesn't show them/);
  assert.match(full({ ...job, description: 'We use Vue.' }), /If there is no such gap, don't mention one/);
  assert.match(full({ ...job, description: 'You know Vue and NestJS. Kubernetes is a plus.' }), /It requires NestJS: pick the one/);
  assert.match(full({ ...job, description: 'At least one language (we use Python, TypeScript and Go).' }), /them: Python, Go\. Never say .+ None of them is a requirement the candidate fails/);
});
