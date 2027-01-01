// AOS26: India time on the website, around midnight in India (18:30 UTC).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { daysFromNow, formatDayMonth, formatTime, fromBoxes, toDayBox, toTimeBox } from './dates.js';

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

test('a time of the day, in India', () => {
  assert.match(formatTime('2026-12-01T05:12:00Z'), /^10:42\sam$/i);
  assert.equal(formatTime(null), '');
});

test('chart labels', () => {
  assert.equal(formatDayMonth(midnight), '1 Dec');
});

test('how far away a day is, by the calendar in India', () => {
  const at = (value, now) => daysFromNow(value, new Date(now));
  assert.equal(at('2026-12-31T23:59:59+05:30', '2026-12-31T09:00:00+05:30'), 'today');
  assert.equal(at('2026-12-31T23:59:59+05:30', '2027-01-01T09:00:00+05:30'), '1 day ago');
  assert.equal(at('2027-01-03T23:59:59+05:30', '2027-01-01T09:00:00+05:30'), 'in 2 days');
  assert.equal(at(midnight, '2026-11-30T18:29:00Z'), 'tomorrow');
});
