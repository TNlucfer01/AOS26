// AOS26: how a student group is doing (D-96), without a database.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { groupInput, groupOut, groupsOut, howTheyDo } from '../services/student.groups.js';

const now = new Date('2037-05-31T12:00:00+05:30');
const daysAgo = (days) => new Date(now.getTime() - days * 864e5);
const took = (student_id, days, accuracy, group_id = 7) => ({
  student_id: String(student_id),
  group_id: String(group_id),
  taken: true,
  accuracy: String(accuracy),
  happened_at: daysAgo(days),
});
const missed = (student_id, days) => ({ ...took(student_id, days, 0), taken: false, accuracy: null });
const student = (id, name, group_id = '7') => ({
  id: String(id),
  name,
  roll_no: `AB${id}`,
  level: 2,
  status: 'active',
  group_id,
});

test('the last 30 days, and the average of the 30 days before', () => {
  assert.deepEqual(howTheyDo([took(1, 2, 90), took(2, 29, 75), missed(1, 5), took(1, 31, 60)], now), {
    averagePercent: 83, // 82.5
    beforePercent: 60,
    taken: 2,
    missed: 1,
  });
  assert.deepEqual(howTheyDo([], now), { averagePercent: null, beforePercent: null, taken: 0, missed: 0 });
});

test('every group has its own numbers, and every student says which group is theirs', () => {
  const out = groupsOut({
    groups: [
      { id: '7', name: 'Saturday 4 pm' },
      { id: '8', name: 'Sunday' },
    ],
    students: [student(1, 'Anu'), student(2, 'Ravi'), student(3, 'Zoya', null)],
    tests: [took(1, 2, 90)],
    now,
  });
  assert.deepEqual(
    out.groups.map((g) => [g.name, g.students, g.averagePercent]),
    [
      ['Saturday 4 pm', 2, 90],
      ['Sunday', 0, null],
    ],
  );
  assert.deepEqual(
    out.students.map((s) => s.groupId),
    [7, 7, null],
  );
});

test('a group lists the lowest average first, and somebody without marks last', () => {
  const group = groupOut({
    group: { id: '7', name: 'Saturday 4 pm' },
    students: [student(1, 'Anu'), student(2, 'Ravi'), student(3, 'Zoya'), student(4, 'Other', '8')],
    tests: [took(1, 2, 90), took(2, 2, 40), missed(3, 2), took(4, 2, 10, 8)],
    now,
  });
  assert.deepEqual(
    group.students.map((s) => [s.name, s.averagePercent, s.missed]),
    [
      ['Ravi', 40, 0],
      ['Anu', 90, 0],
      ['Zoya', null, 1],
    ],
  );
  assert.equal(group.averagePercent, 65);
});

test('a group needs a name of at most 40 letters, and real students', () => {
  assert.deepEqual(groupInput({ name: '  Saturday 4 pm ', studentIds: [3, '3', 4] }), {
    name: 'Saturday 4 pm',
    studentIds: [3, 4],
  });
  assert.deepEqual(groupInput({ name: 'Empty' }).studentIds, []);
  for (const [body, code] of [
    [{}, 'REQUIRED'],
    [{ name: '   ' }, 'REQUIRED'],
    [{ name: 'x'.repeat(41) }, 'TOO_LONG'],
    [{ name: 'A', studentIds: ['x'] }, 'INVALID'],
    [{ name: 'A', studentIds: 'x' }, 'INVALID'],
  ]) {
    assert.throws(() => groupInput(body), { code }, JSON.stringify(body));
  }
});
