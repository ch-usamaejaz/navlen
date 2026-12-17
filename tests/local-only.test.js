import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isLocalHost, isLocalOrigin, localOnly, bookmarkletKey, checkBookmarkletKey } from '../src/local-only.js';

test('local-only: only host names for this computer pass (no DNS rebinding)', () => {
  for (const host of ['127.0.0.1:3001', 'localhost:3001', 'LOCALHOST', '[::1]:3001']) {
    assert.equal(isLocalHost(host), true, host);
  }
  for (const host of [undefined, '', 'attacker.example:3001', '192.168.1.20:3001', 'localhost.attacker.example', 'localhost:3001@attacker.example']) {
    assert.equal(isLocalHost(host), false, String(host));
  }
});

test('local-only: only pages served from this computer count as local', () => {
  for (const origin of ['http://localhost:5173', 'http://127.0.0.1:5174', 'http://[::1]:5173', 'https://localhost']) {
    assert.equal(isLocalOrigin(origin), true, origin);
  }
  for (const origin of ['https://attacker.example', 'null', 'http://localhost.attacker.example', 'http://192.168.1.20:5173', 'file:///C:/page.html', '']) {
    assert.equal(isLocalOrigin(origin), false, origin);
  }
});

/** Runs the middleware once: 'next' when it lets the request through, else the status sent. */
function decide(middleware, { method = 'GET', path = '/api/stats', host = '127.0.0.1:3001', origin } = {}) {
  const headers = origin === undefined ? { host } : { host, origin };
  let status = null;
  const res = { status(code) { status = code; return this; }, json() { return this; } };
  let passed = false;
  middleware({ method, path, headers }, res, () => { passed = true; });
  return passed ? 'next' : status;
}

test('local-only: the dashboard and local tools get through, other sites and hosts get a 403', () => {
  const warnings = [];
  const guard = localOnly({ open: [/^\/api\/bookmarklet\/\d+$/], warn: (line) => warnings.push(line) });
  assert.equal(decide(guard), 'next', 'curl, and the Vite proxy for GETs');
  assert.equal(decide(guard, { method: 'POST', origin: 'http://localhost:5173' }), 'next', 'the dashboard');
  assert.equal(decide(guard, { method: 'POST', origin: 'https://attacker.example' }), 403);
  assert.equal(decide(guard, { origin: 'https://attacker.example' }), 403);
  assert.equal(decide(guard, { method: 'POST', origin: 'null' }), 403, 'sandboxed frames send Origin: null');
  assert.equal(decide(guard, { host: 'attacker.example:3001' }), 403);
  assert.equal(decide(guard, { path: '/api/bookmarklet/12', origin: 'https://jobs.example' }), 'next');
  assert.equal(decide(guard, { method: 'POST', path: '/api/bookmarklet/12', origin: 'https://jobs.example' }), 403);
  assert.equal(decide(guard, { path: '/api/bookmarklet/12/more', origin: 'https://jobs.example' }), 403);
  // Each refused host or site is logged once.
  decide(guard, { origin: 'https://attacker.example' });
  assert.equal(warnings.filter((w) => w.includes('https://attacker.example')).length, 1);
});

test('local-only: a bookmarklet key opens its own job and no other', () => {
  const key = bookmarkletKey('s3cret', 12);
  assert.equal(checkBookmarkletKey('s3cret', 12, key), true);
  assert.equal(checkBookmarkletKey('s3cret', '12', key), true, 'route params are strings');
  assert.equal(checkBookmarkletKey('s3cret', 13, key), false);
  assert.equal(checkBookmarkletKey('another secret', 12, key), false);
  assert.equal(checkBookmarkletKey('s3cret', 12, undefined), false);
  assert.equal(checkBookmarkletKey('s3cret', 12, [key]), false, '?key=a&key=b arrives as an array');
  assert.equal(checkBookmarkletKey('s3cret', 12, key.slice(1)), false);
});
