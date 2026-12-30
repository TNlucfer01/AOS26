// AOS26: the message after something was done with a student (card 28).
import test from 'node:test';
import assert from 'node:assert/strict';
import { studentDone } from './studentActions.js';

test('says what happened, by name', () => {
  const anu = { name: 'Anu', status: 'active' };
  assert.equal(studentDone('saved', anu), 'Anu saved.');
  assert.equal(studentDone('deleted', anu), 'Anu deleted.');
  assert.equal(studentDone('archive', { ...anu, status: 'archived' }), 'Anu is now inactive.');
  assert.equal(studentDone('archive', anu), 'Anu is active again.');
});
