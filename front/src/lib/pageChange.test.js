// AOS26: one save, and every load of the page asks again (review card 47).
import test from 'node:test';
import assert from 'node:assert/strict';
import { onPageChanged, pageChanged, pageChanges } from './pageChange.js';

test('each load hears a save once, until it is gone', () => {
  const heard = [];
  const before = pageChanges();
  const stopList = onPageChanged(() => heard.push('list'));
  const stopCard = onPageChanged(() => heard.push('card'));
  pageChanged();
  assert.deepEqual(heard, ['list', 'card']);
  stopList();
  pageChanged();
  assert.deepEqual(heard, ['list', 'card', 'card']);
  assert.equal(pageChanges(), before + 2);
  stopCard();
});
