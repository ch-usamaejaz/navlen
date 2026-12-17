// Does it matter that you lack it? What a posting requires, what another skill makes up for, and what is extra.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gapsIn, howAsked, mostFor, settleGaps } from '../src/gaps.js';

const resume = {
  summary: 'Engineer in payments.', experience: [{ title: 'Engineer', company: 'Tidewell Pay', highlights: ['Built payouts.'] }],
  skills: { languages: ['TypeScript', 'SQL'], backend: ['Node.js', 'PostgreSQL'], cloud: ['AWS (basic)'], ai: ['Model Context Protocol (MCP)'] },
};
const job = (...lines) => ({ title: 'Software Engineer', company: 'Quay', description: lines.join('\n') });
const asks = (text, ...names) => names.map(howAsked(job(text), resume));

test('one of several is enough', () => {
  assert.deepEqual(asks('Proficiency in at least one modern language (we use Python, TypeScript, Rust, Go).', 'Python', 'Rust', 'Go'), ['met', 'met', 'met']);
  assert.deepEqual(asks('You know Python, TypeScript or Go.', 'Python', 'Go'), ['met', 'met']);
  assert.deepEqual(asks('Experience with AWS, GCP, or Azure.', 'Azure'), ['met']);
  assert.deepEqual(asks('One or more of: Kafka, RabbitMQ.', 'Kafka'), ['must'], 'you have none of them');
  assert.deepEqual(asks('Experience with Java or a similar language.', 'Java'), ['met'], 'TypeScript is one');
  assert.deepEqual(asks('Experience with Kafka or similar.', 'Kafka'), ['must'], 'nothing of yours is like it');
});

test('what stands beside a choice is not a part of it', () => {
  assert.deepEqual(asks('Strong TypeScript skills and experience with Kafka or RabbitMQ.', 'Kafka', 'RabbitMQ'), ['must', 'must']);
  assert.deepEqual(asks('We use Node.js, Python or Go.', 'Python'), ['must'], 'Node.js is no language, so this may be two things');
  assert.deepEqual(asks('You have TypeScript and Kubernetes.', 'Kubernetes'), ['must']);
});

test('a plus is no requirement, in a sentence or below a heading', () => {
  assert.deepEqual(asks('You know TypeScript. Kubernetes is a plus. Terraform is needed.', 'Kubernetes', 'Terraform'), ['bonus', 'must']);
  const how = howAsked(job('Requirements', '• Docker in production', 'Nice to have:', '• Kubernetes', '• Terraform is used daily', 'What we offer', '• Training in Rust'), resume);
  assert.deepEqual(['Docker', 'Kubernetes', 'Terraform', 'Rust'].map(how), ['must', 'bonus', 'bonus', 'must']);
  assert.deepEqual(asks('Kubernetes is a plus.\nYou run our Kubernetes clusters.', 'Kubernetes'), ['must'], 'the stronger one counts');
  assert.deepEqual(asks('You like the sea.', 'Kubernetes'), [null]);
});

test('a score keeps what counts', () => {
  const posting = job('At least one of Python, TypeScript or Rust.', 'You run Kubernetes.', 'Preferred qualifications', '• Terraform', '• Legal software');
  const analysis = { summary: 'x', missingSkills: ['Python', 'Kubernetes (EKS)', 'Terraform', 'MCP', 'AWS (EC2, S3)', 'Specific tech stack details', 'Specified tech stack', 'French language'], niceToHave: ['Rust', 'Legal software'] };
  assert.deepEqual(settleGaps(analysis, posting, resume), { summary: 'x', missingSkills: ['Kubernetes (EKS)', 'AWS (EC2, S3)', 'French language'], niceToHave: ['Terraform', 'Legal software'] });
  assert.equal(settleGaps(null, posting, resume), null);
  assert.equal(settleGaps(analysis, posting, null), analysis, 'without a resume nothing is known');
  assert.deepEqual(settleGaps({ missingSkills: ['Go'] }, posting, resume), { missingSkills: ['Go'], niceToHave: [] }, 'a score from before');
});

test('a letter owns up to requirements only', () => {
  assert.deepEqual(gapsIn(job('At least one of Python or TypeScript. You run Kubernetes.'), resume), { names: ['Python', 'Kubernetes'], required: ['Kubernetes'] });
});

test('every requirement you lack lowers the most a job can score', () => {
  assert.deepEqual([0, 1, 2, 3, 4, 5, 9].map(mostFor), [100, 89, 84, 74, 64, 59, 59]);
});
