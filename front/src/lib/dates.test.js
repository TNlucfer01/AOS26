// AOS26: India time on the website, around midnight in India (18:30 UTC).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatDayMonth, fromBoxes, toDayBox, toTimeBox } from './dates.js';

const midnight = '2026-11-30T18:30:00.000Z'; // 1 December, 00:00 in India

test('a moment fills the date and time boxes in India time, and comes back the same', () => {
  assert.equal(toDayBox(midnight), '2026-12-01');
  assert.equal(toTimeBox(midnight), '00:00');
  assert.equal(toDayBox('2026-11-30T18:29:00Z'), '2026-11-30');
  assert.equal(fromBoxes('2026-12-01', '00:00'), midnight);
});

test('no date is an empty box', () => {
  assert.equal(toDayBox(null), '');
  assert.equal(toTimeBox(null), '');
  assert.equal(formatDayMonth(null), '');
});

test('chart labels', () => {
  assert.equal(formatDayMonth(midnight), '1 Dec');
});
