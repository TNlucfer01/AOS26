// AOS26: India time (utils/indiaTime.js). A few moments around midnight in
// India, which is 18:30 UTC the day before, cover every caller.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  dateToIstDayHour,
  daysUntil,
  dayTimeWords,
  dayWords,
  inDaysWords,
  indiaDay,
  istHourToDate,
  todayInIndia,
} from '../utils/indiaTime.js';

const lastMinute = '2026-11-30T18:29:59Z'; // 30 November, 23:59 in India
const midnight = '2026-11-30T18:30:00Z'; // 1 December, 00:00 in India

test('the day changes at midnight in India, not in UTC', () => {
  assert.equal(indiaDay(lastMinute), '2026-11-30');
  assert.equal(indiaDay(midnight), '2026-12-01');
  assert.equal(indiaDay(new Date('2026-12-31T20:00:00Z')), '2027-01-01', 'the year too');
});

test('a day and hour, and back to the same moment', () => {
  assert.deepEqual(dateToIstDayHour(midnight), { day: '2026-12-01', hour: 0 });
  assert.deepEqual(dateToIstDayHour(lastMinute), { day: '2026-11-30', hour: 23 });
  assert.equal(istHourToDate('2026-12-01', 0).toISOString(), '2026-11-30T18:30:00.000Z');
  assert.equal(istHourToDate('2026-12-01', 9).toISOString(), '2026-12-01T03:30:00.000Z');
});

test('days until a moment are counted by the calendar, not in blocks of 24 hours', () => {
  assert.equal(daysUntil(midnight, lastMinute), 1); // one minute later, but tomorrow
  assert.equal(daysUntil(lastMinute, midnight), -1);
  assert.equal(daysUntil('2026-12-01T18:29:59Z', midnight), 0); // the last second of today
  assert.deepEqual([0, 1, 3].map(inDaysWords), ['today', 'tomorrow', 'in 3 days']);
});

test('the words in messages', () => {
  assert.equal(dayWords(lastMinute), '30 Nov 2026');
  assert.equal(dayWords(midnight), '1 Dec 2026');
  assert.equal(dayTimeWords(midnight), '1 Dec, 12:00 am');
  assert.equal(dayTimeWords('2026-12-01T06:30:00Z'), '1 Dec, 12:00 pm');
  assert.equal(dayTimeWords('2026-12-18T14:35:00Z'), '18 Dec, 8:05 pm');
});

test('today in India', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date(midnight) });
  assert.equal(todayInIndia(), '2026-12-01');
});
