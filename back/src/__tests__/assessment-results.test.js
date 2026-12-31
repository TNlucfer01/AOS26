// AOS26: one Assessment's results as the Owner reads them
// (services/assessment.results.js). Pure rules, no database.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ownerResults } from '../services/assessment.results.js';

const attempt = (id, name, level, status, marks = {}) => ({
  id: String(id),
  student_id: String(id + 100),
  name,
  roll_no: `R-${id}`,
  level,
  out_of: level === 5 ? 20 : 50,
  status,
  score: null,
  accuracy_percent: null,
  time_taken_seconds: null,
  submitted_at: null,
  ...marks,
});
const marks = (score, accuracy, seconds) => ({
  score,
  accuracy_percent: accuracy, // pg sends numeric as a string
  time_taken_seconds: seconds,
  submitted_at: '2026-12-26T10:00:00Z',
});

const attempts = [
  attempt(1, 'Asha', 2, 'submitted', marks(46, '92.00', 492)),
  attempt(2, 'Bala', 2, 'submitted', marks(44, '88.00', 541)),
  attempt(3, 'Divya', 5, 'started'),
  attempt(4, 'Karthik', 5, 'submitted', marks(19, '95.00', 460)),
  attempt(5, 'Meena', 2, 'auto_submitted', marks(44, '88.00', 541)),
  attempt(6, 'Ravi', 2, 'assigned'),
  attempt(7, 'Zoya', 7, 'assigned'),
];

test('students: by level, best first, with their rank in the level and accuracy', () => {
  const { students } = ownerResults(attempts, { closed: false });
  assert.deepEqual(
    students.map((s) => [s.level, s.rank, s.name, s.score, s.outOf, s.accuracyPercent, s.autoSubmitted]),
    [
      [2, 1, 'Asha', 46, 50, 92, false],
      [2, 2, 'Bala', 44, 50, 88, false],
      [2, 2, 'Meena', 44, 50, 88, true],
      [5, 1, 'Karthik', 19, 20, 95, false],
    ],
  );
  assert.equal(students[0].id, 101, 'the student, not the attempt');
  assert.equal(students[0].attemptId, 1, 'opens their answers');
  assert.equal(students[0].submittedAt, '2026-12-26T10:00:00Z');
});

test('summary: how many took it, average, best and average time', () => {
  const { summary } = ownerResults(attempts, { closed: false });
  assert.deepEqual([summary.took, summary.assigned], [4, 7]);
  assert.equal(summary.averageWords, '38.3', 'no shared total: the papers differ in length');
  assert.equal(summary.bestWords, '46/50');
  assert.equal(summary.averageTimeSeconds, 509);
});

test('levels: each one it was sent to, also one nobody has taken', () => {
  const { levels } = ownerResults(attempts, { closed: false });
  assert.deepEqual(levels, [
    {
      level: 2,
      took: 3,
      assigned: 4,
      outOf: 50,
      average: 44.7,
      best: 46,
      averageAccuracyPercent: 89.3,
      averageTimeSeconds: 525,
    },
    {
      level: 5,
      took: 1,
      assigned: 2,
      outOf: 20,
      average: 19,
      best: 19,
      averageAccuracyPercent: 95,
      averageTimeSeconds: 460,
    },
    {
      level: 7,
      took: 0,
      assigned: 1,
      outOf: 50,
      average: null,
      best: null,
      averageAccuracyPercent: null,
      averageTimeSeconds: null,
    },
  ]);
});

test("notTaken says who is inside it, who hasn't started, and who Missed it", () => {
  const states = (closed) =>
    ownerResults(attempts, { closed }).notTaken.map((s) => [s.name, s.levelName, s.stateWords]);
  assert.deepEqual(states(false), [
    ['Divya', 'Level 5', 'Taking it now'],
    ['Ravi', 'Level 2', 'Not started'],
    ['Zoya', 'Level 7', 'Not started'],
  ]);
  // A student who started before the end keeps their full minutes (AD-12).
  assert.deepEqual(states(true), [
    ['Divya', 'Level 5', 'Taking it now'],
    ['Ravi', 'Level 2', 'Missed'],
    ['Zoya', 'Level 7', 'Missed'],
  ]);
});

test('nobody has taken it yet', () => {
  const r = ownerResults([attempt(6, 'Ravi', 2, 'assigned')], { closed: false });
  assert.deepEqual(r.students, []);
  assert.equal(r.summary.averageWords, null);
  assert.equal(r.summary.averageTimeSeconds, null);
  assert.equal(r.levels[0].took, 0);
});
