// AOS26: a login link can't lead to another site.
import test from 'node:test';
import assert from 'node:assert/strict';
import { safeNext } from './safeNext.js';

const next = (address) => safeNext(address, 'https://admin.test');

test('a page of this website, with its filters', () => {
  assert.equal(next('/payments?status=pending#top'), '/payments?status=pending#top');
});

test('another site, however it is written, is the Dashboard', () => {
  for (const address of [
    '//evil.com',
    '/\\evil.com',
    '/\t/evil.com',
    'https://evil.com',
    'evil.com',
    '',
    null,
  ]) {
    assert.equal(next(address), '/', String(address));
  }
});
