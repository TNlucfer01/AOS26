// AOS26: how a percent is shown (D-99, utils/percent.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { averagePercent, percentOf, shownPercent } from '../utils/percent.js';

test('one decimal, rounded down', () => {
  assert.deepEqual(
    [79.75, 99.67, 99.96, 100, 0, '81.40', 79.7].map(shownPercent),
    [79.7, 99.6, 99.9, 100, 0, 81.4, 79.7],
  );
  assert.equal(shownPercent(null), null);
});

test('a part of a whole: 299 of 300 is not 100%', () => {
  assert.equal(percentOf(299, 300), 99.6);
  assert.equal(percentOf(2, 3), 66.6);
  assert.equal(percentOf(300, 300), 100);
  assert.equal(percentOf(0, 0), null);
});

test('an average, from the two decimals that are saved', () => {
  assert.equal(averagePercent([79.5, 80]), 79.7);
  assert.equal(averagePercent(['33.33', '33.33', '83.33', null]), 50); // 1/3, 1/3 and 5/6
  assert.equal(averagePercent([null]), null);
});
