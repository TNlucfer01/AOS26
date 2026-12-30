// AOS26: the rules behind the Academy app's Home for today and the exam day
// list (D-95). Pure: the rows are written here.

import test from 'node:test';
import assert from 'node:assert/strict';
import { examDayStatus, homeToday, studentsToCheck } from '../services/academy.today.js';

const student = (id, name, tests) =>
  tests.map((t) => ({
    student_id: id,
    name,
    level: 2,
    taken: t !== 'missed',
    accuracy: t === 'missed' ? null : t,
  }));
const words = (rows) => studentsToCheck(rows).students.map((s) => [s.name, s.reasonWords]);

test('a student who missed the last two tests, or fell far below their usual, is on the list', () => {
  const rows = [
    ...student(1, 'Anu', ['missed', 'missed', 80]),
    ...student(2, 'Ravi', [60, 64, 88, 84]),
    ...student(3, 'Meena', ['missed', 90, 40, 40]), // one missed test is no pattern
    ...student(4, 'Kumar', [80, 82, 90, 88]), // a small fall
    ...student(5, 'Devi', [10, 90, 90]), // one bad test, too few to compare
    ...student(6, 'Priya', ['missed', 'missed', 'missed']),
  ];
  assert.deepEqual(words(rows), [
    ['Priya', 'Missed the last 3 tests'],
    ['Anu', 'Missed the last 2 tests'],
    ['Ravi', 'Accuracy down from 86% to 62%'],
  ]);
});

test('Home gets at most 10 students, and how many there are in all', () => {
  const rows = Array.from({ length: 12 }, (_, i) =>
    student(i + 1, `S${i + 10}`, ['missed', 'missed']),
  ).flat();
  const { total, students } = studentsToCheck(rows);
  assert.deepEqual([total, students.length], [12, 10]);
});

test("today's exams are grouped by competition, one line for each slot", () => {
  const { examsToday } = homeToday({
    tests: [],
    closing: [],
    exams: [
      { competition_id: '7', name: 'Winter Cup', slot: 10, students: 3 },
      { competition_id: '7', name: 'Winter Cup', slot: 11, students: 1 },
    ],
  });
  assert.deepEqual(examsToday, [
    {
      competitionId: 7,
      name: 'Winter Cup',
      slots: [
        { slot: 10, slotLabel: '10:00–11:00', students: 3 },
        { slot: 11, slotLabel: '11:00–12:00', students: 1 },
      ],
    },
  ]);
});

test('where a student is on the exam day follows their attempt, then the clock', () => {
  const slot = {
    slotStart: new Date('2037-05-20T10:00:00+05:30'),
    slotEnd: new Date('2037-05-20T11:00:00+05:30'),
  };
  const at = (time, attempt = null) =>
    examDayStatus({ attempt_status: attempt }, slot, new Date(`2037-05-20T${time}:00+05:30`));
  assert.equal(at('09:59'), 'waiting');
  assert.equal(at('10:00'), 'not_started');
  assert.equal(at('10:30', 'started'), 'taking');
  assert.equal(at('10:30', 'submitted'), 'handed_in');
  assert.equal(at('11:30', 'auto_submitted'), 'handed_in');
  assert.equal(at('11:00'), 'absent');
});
