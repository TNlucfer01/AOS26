// AOS26: "This month" in the Student app's Progress (D-95). Pure: the clock and
// the rows are written here.

import test from 'node:test';
import assert from 'node:assert/strict';
import { monthReport, monthStarts } from '../services/student.month.js';

const NOW = new Date('2037-05-20T12:00:00+05:30');
const finished = (name, day, score) => ({
  list: 'finished',
  name,
  submitted_at: `${day}T18:00:00+05:30`,
  accuracy_percent: String(score * 2), // out of 50
});
const type = (words, percent) => ({ type: words, typeWords: words, right: percent, total: 100, percent });
const report = (parts) => monthReport({ tests: [], types: [], changes: [], now: NOW, ...parts });

test('the month starts at midnight in India, and January looks back at December', () => {
  const { name, thisMonth, lastMonth } = monthStarts(new Date('2037-01-01T00:30:00+05:30'));
  assert.equal(name, 'January 2037');
  assert.equal(thisMonth.toISOString(), '2036-12-31T18:30:00.000Z');
  assert.equal(lastMonth.toISOString(), '2036-11-30T18:30:00.000Z');
});

test('tests taken and missed, the average against last month, and the best marks yet', () => {
  const month = report({
    tests: [
      finished('Weekly 14', '2037-05-12', 47),
      { list: 'missed', name: 'Weekly 13', closed_at: '2037-05-05T18:00:00+05:30' },
      finished('Weekly 12', '2037-05-01', 41),
      finished('Weekly 11', '2037-04-20', 40),
      finished('Weekly 1', '2037-01-20', 45),
      { list: 'to_take', name: 'Weekly 15' },
    ],
  });
  assert.equal(month.name, 'May 2037');
  assert.deepEqual([month.taken, month.missed], [2, 1]);
  assert.deepEqual([month.averagePercent, month.lastMonthPercent], [88, 80]);
  assert.deepEqual(month.bestYet, { testName: 'Weekly 14', percent: 94 });
});

test('a first month has nothing to compare with, so it claims no record', () => {
  const month = report({ tests: [finished('Weekly 1', '2037-05-12', 47)] });
  assert.deepEqual([month.lastMonthPercent, month.bestYet, month.newLevelName], [null, null, null]);
});

test('strongest and weakest need two types that differ', () => {
  const [add, times] = [type('Add', 90), type('Multiply', 60)];
  assert.deepEqual(
    [report({ types: [times, add] }).strongest, report({ types: [times, add] }).weakest],
    [add, times],
  );
  assert.equal(report({ types: [add] }).strongest, null);
  assert.equal(report({ types: [add, type('Divide', 90)] }).weakest, null);
});

test('a new Level shows only when it went up this month', () => {
  const move = (to_level, from_level, day) => ({ to_level, from_level, created_at: `${day}T10:00:00+05:30` });
  assert.equal(report({ changes: [move(3, 2, '2037-05-03')] }).newLevelName, 'Level 3');
  assert.equal(report({ changes: [move(3, 2, '2037-04-30')] }).newLevelName, null);
  assert.equal(report({ changes: [move(2, 3, '2037-05-03')] }).newLevelName, null); // a correction
});

test('a move up that was undone is not shown; two moves show the last Level', () => {
  const move = (to_level, from_level, day) => ({ to_level, from_level, created_at: `${day}T10:00:00+05:30` });
  const level = (...changes) => report({ changes }).newLevelName; // newest first
  assert.equal(level(move(2, 3, '2037-05-04'), move(3, 2, '2037-05-03')), null);
  assert.equal(level(move(4, 3, '2037-05-09'), move(3, 2, '2037-05-03')), 'Level 4');
  assert.equal(level(move(3, 4, '2037-05-09'), move(4, 2, '2037-05-03')), 'Level 3');
  assert.equal(level(move(2, 3, '2037-05-04'), move(3, 2, '2037-04-28')), null);
});
