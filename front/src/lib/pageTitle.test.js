import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pageTitle } from './pageTitle.js';

test('the page comes first in the tab, then the website', () => {
  assert.equal(pageTitle('Students'), 'Students · Abacus Online');
  assert.equal(pageTitle('Receipt AOS-26-0012'), 'Receipt AOS-26-0012 · Abacus Online');
});

test('a page without a name still says which website it is', () => {
  assert.equal(pageTitle(), 'Abacus Online');
  assert.equal(pageTitle(null), 'Abacus Online');
});
