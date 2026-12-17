// What happens to a job that waits for you when its posting closes, without a database.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { statusForPosting } from '../src/tracker.js';

const monday = new Date('2026-12-14T09:00:00Z');
const tuesday = new Date('2026-12-15T09:00:00Z');
const NOTE = 'They took the posting down';

test('a job that closed is skipped, once', () => {
  assert.equal(statusForPosting({ status: 'new', isGone: true, goneAt: monday }), 'skipped');
  assert.equal(statusForPosting({ status: 'interested', isGone: true, goneAt: monday }), 'skipped');
  assert.equal(statusForPosting({ status: 'new', isGone: true, goneAt: monday, skippedAt: tuesday }), null, 'you brought it back');
  assert.equal(statusForPosting({ status: 'new', isGone: true, goneAt: tuesday, skippedAt: monday }), 'skipped', 'it closed again');
});

test('one that is up again comes back as what it was, if Navlen skipped it', () => {
  const up = { status: 'skipped', isGone: false };
  assert.equal(statusForPosting({ ...up, lastNote: NOTE }), 'new');
  assert.equal(statusForPosting({ ...up, lastNote: NOTE, before: 'status:interested' }), 'interested');
  assert.equal(statusForPosting({ ...up, lastNote: null }), null, "you skipped it: the employer's own page may know more");
  assert.equal(statusForPosting({ status: 'new', isGone: false, lastNote: NOTE }), null);
});
