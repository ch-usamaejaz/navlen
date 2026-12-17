// What the AI hears about the jobs you applied to and skipped, without a database.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SKIP_REASONS, decisionsText } from '../src/skips.js';
import { buildQuickPrompt } from '../src/gemini.js';

const skipped = [
  { title: 'Platform  Engineer', company: 'Quay', skip_reason: 'skills', missing: ['Kubernetes', 'Go'] },
  { title: 'Vue Developer', skip_reason: 'place', location: 'Oslo, Norway', work_mode: 'onsite' },
  { title: 'Web Developer', skip_reason: 'pay', salary_min_usd: 40000, salary_max_usd: 45000, salary_currency: 'USD' },
  { title: 'Sales Engineer', skip_reason: 'work' },
  { title: 'Old One', skip_reason: 'closed' },
  { title: 'No Idea', skip_reason: null },
];

test('each skip comes with its reason, and only the ones that say something', () => {
  const text = decisionsText({ applied: [{ title: 'Senior Vue Engineer', company: 'Acme', score: 88 }, { title: 'Not scored', score: null }], skipped });
  assert.match(text, /similar ones should score higher:\n- "Senior Vue Engineer" \(score 88\)\n- "Not scored"\n/);
  assert.match(text, /- "Platform Engineer": it needs skills they lack \(Kubernetes, Go\)\n- "Vue Developer": its location or visa \(Oslo, Norway, onsite\)\n- "Web Developer": its pay \(\$40k to \$45k\)\n- "Sales Engineer": not the kind of work they want\n$/);
  assert.doesNotMatch(text, /Old One|No Idea|Quay|Acme/, 'nothing to learn from, and no companies');
  assert.match(decisionsText({ skipped }, { withCompany: true }), /"Platform Engineer" at Quay/);
});

test('nothing decided yet, nothing said', () => {
  assert.equal(decisionsText(), '');
  assert.equal(decisionsText({ applied: [], skipped: skipped.slice(4) }), '');
  assert.deepEqual(SKIP_REASONS, ['work', 'skills', 'place', 'pay', 'closed']);
});

test('the first look learns from it too', () => {
  const prompt = buildQuickPrompt({ name: 'Sam Rivera', skills: {} }, ['[job 1] Vue Engineer'], { calibration: decisionsText({ skipped }) });
  assert.match(prompt, /PAST DECISIONS:[^]+Sales Engineer[^]+Return \{"results"/);
  assert.doesNotMatch(buildQuickPrompt({ skills: {} }, ['[job 1] Vue Engineer']), /PAST DECISIONS/);
});
