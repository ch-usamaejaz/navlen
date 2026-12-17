// Which addresses a logo may come from, and which pictures work as one.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isLogo, isWebAddress, pictureInfo } from '../src/logos.js';

test('isWebAddress: https on the open web only', () => {
  assert.ok(isWebAddress('https://cdn.example.com/logos/quill.png'));
  for (const bad of ['http://cdn.example.com/a.png', 'https://localhost/a.png', 'https://127.0.0.1/a.png', 'https://[::1]/a.png', 'https://192.168.0.1/a.png',
    'https://2130706433/a.png', 'https://router.lan/a.png', 'https://printer.local/a.png', 'file:///etc/hosts', 'data:image/png;base64,AA', 'a.png', '', null]) {
    assert.ok(!isWebAddress(bad), String(bad));
  }
});

const bytes = (...parts) => Buffer.concat([...parts.map((p) => (typeof p === 'string' ? Buffer.from(p, 'latin1') : Buffer.from(p))), Buffer.alloc(40)]);
const u16 = (n) => [n >> 8, n & 255];

test('pictureInfo: the kind and size, by the bytes and not by the name', () => {
  assert.deepEqual(pictureInfo(bytes('\x89PNG\r\n\x1a\n', [0, 0, 0, 13], 'IHDR', [0, 0, ...u16(512), 0, 0, ...u16(400)])), { type: 'image/png', width: 512, height: 400 });
  assert.deepEqual(pictureInfo(bytes('GIF89a', [64, 0, 48, 0])), { type: 'image/gif', width: 64, height: 48 });
  assert.deepEqual(pictureInfo(bytes([0xff, 0xd8, 0xff, 0xe0, 0, 4, 1, 2, 0xff, 0xc2, 0, 17, 8, ...u16(300), ...u16(320)])), { type: 'image/jpeg', width: 320, height: 300 });
  assert.deepEqual(pictureInfo(bytes('RIFF', [0, 0, 0, 0], 'WEBPVP8X', [10, 0, 0, 0, 0, 0, 0, 0, 255, 0, 0, 127, 0, 0])), { type: 'image/webp', width: 256, height: 128 });
  for (const other of ['<svg xmlns="http://www.w3.org/2000/svg">', '<!doctype html><title>Sign in</title>', '']) assert.equal(pictureInfo(bytes(other)), null);
  assert.equal(pictureInfo(Buffer.from('GIF')), null, 'cut short');
});

test('isLogo: about square, and neither a speck nor a poster', () => {
  const is = (width, height) => isLogo({ type: 'image/png', width, height });
  assert.ok(is(512, 512) && is(128, 120) && is(2000, 2001));
  assert.ok(!is(200, 75), 'a name written out');
  assert.ok(!is(16, 16) && !is(4000, 4000));
  assert.equal(isLogo(null), false);
});
