// AOS26: a server that does not answer is not a log out.
import test from 'node:test';
import assert from 'node:assert/strict';
import { statusAfter } from './sessionCheck.js';

test('no answer, or a server that is still starting, is not a log out', () => {
  for (const status of [0, 500, 502, 503, 504]) assert.equal(statusAfter({ status }), 'unreachable');
});

test('the server says nobody is logged in: the login page', () => {
  assert.equal(statusAfter({ status: 401 }), 'out');
});
