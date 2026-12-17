import { test } from 'node:test';
import assert from 'node:assert/strict';
import { asksFor, skillCalled, skillsToLearn } from '../src/skills.js';

const job = (description, missing = [], more = {}) => ({ title: 'Engineer', company: 'Quay', description, missing, ...more });
const asks = (name, ...args) => asksFor(skillCalled(name), job(...args));

test('a skill counts however the posting writes it', () => {
  for (const text of ['We run on Kubernetes.', 'Experience with k8s', 'deployed to EKS', 'kubernetes/Docker']) assert.ok(asks('Kubernetes', text), text);
  for (const text of ['Next.js', 'NextJS and React', 'next js']) assert.ok(asks('Next.js', text), text);
  for (const text of ['C#', 'C#/.NET', '(C#)', 'C#.']) assert.ok(asks('C#', text), text);
  assert.ok(asks('CI/CD', 'continuous integration'));
  assert.ok(asks('Go', 'Our services are in Go and Python.'));
  assert.ok(asks('Go', 'golang'));
  assert.ok(asks('React', 'React, TypeScript'));
  assert.ok(asks('Web accessibility', 'You know WCAG 2.2'));
});

test('an ordinary word that looks like a skill does not', () => {
  for (const text of ['Go to market', 'our Go-to-Market team', 'Go above and beyond', 'ready to go', 'Go live in May']) assert.ok(!asks('Go', text), text);
  for (const [name, text] of [
    ['React', 'you react quickly'], ['Spring Boot', 'Spring 2027 internship'], ['Swift', 'a swift answer'], ['Rust', 'rust-proof'], ['Java', 'JavaScript only'],
    ['C++', 'C# only'], ['Web accessibility', 'Ask us for accessibility accommodations'], ['Phoenix', 'Phoenix, AZ'], ['Sass', 'a SaaS company'], ['Helm', 'at the helm'], ['RAG', 'rag'],
    ['.NET', 'network'], ['Stripe', 'Stripe is a financial infrastructure platform'],
  ]) assert.ok(!asks(name, text), `${name}: ${text}`);
});

test('a company called like a skill talks about itself, but its score can still say you lack it', () => {
  assert.ok(!asks('Datadog', 'Datadog is hiring', [], { company: 'Datadog' }));
  assert.ok(asks('Datadog', 'We watch it with Datadog'));
  assert.ok(asks('Datadog', 'Datadog is hiring', ['Datadog'], { company: 'Datadog' }));
});

test('what the scores say you lack counts too, and names skills nobody listed here', () => {
  assert.ok(asks('AWS', '', ['AWS (EC2, S3, RDS)']));
  assert.ok(asks('Vercel', '', ['AWS / Vercel / DigitalOcean']));
  const jobs = [job('', ['Patient triage', '8+ years of experience']), job('', ['Patient Triage (adults)']), job('', ['patient triage / Phlebotomy', 'Specific backend framework'])];
  assert.deepEqual(skillsToLearn(jobs), [{ name: 'Patient triage', jobs: 3, only: 1 }]);
  assert.equal(jobs.filter((j) => asksFor(skillCalled('Patient triage'), j)).length, 3, 'the list behind it has the same jobs');
});

test('the list leaves out what you have, what you avoid and what is rare, and says where it is all you lack', () => {
  const jobs = [
    job('React, Kubernetes, AWS and Java', ['Kubernetes']), job('React, Kubernetes and AWS', ['Kubernetes', 'AWS']), job('React, Kubernetes and AWS'),
    job('React, k8s and Java'), job('Java, Terraform'),
  ];
  assert.deepEqual(skillsToLearn(jobs, { resume: 'Built a ReactJS dashboard', avoid: ['Java/Kotlin'] }), [{ name: 'Kubernetes', jobs: 4, only: 1 }, { name: 'AWS', jobs: 3, only: 0 }]);
  assert.deepEqual(skillsToLearn([]), []);
});

test('a skill from the address that means nothing finds nothing', () => {
  for (const name of ['', null, undefined, '  ', '(((', '%']) assert.equal(skillCalled(name), null);
  assert.equal(skillCalled('kubernetes').name, 'Kubernetes');
  assert.ok(!asksFor(skillCalled('a(b[c'), job('a(b[c')));
});
