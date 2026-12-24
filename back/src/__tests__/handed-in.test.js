// AOS26: "handed in" is named once (architecture review #5). No DB.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resultsByLevel } from '../services/academy.assessment.js';
import { HANDED_IN, HANDED_IN_SQL } from '../services/assessment.attempt.js';

test('handed in is Submit or the clock, as a list and as SQL', () => {
  assert.deepEqual([...HANDED_IN], ['submitted', 'auto_submitted']);
  assert.equal(HANDED_IN_SQL, "('submitted', 'auto_submitted')");
  assert.throws(() => HANDED_IN.push('marked'), 'the list cannot be changed by a caller');
});

test('results count only handed-in attempts as taken', () => {
  const attempt = (id, status) => ({ id, student_id: id, name: `S${id}`, level: 1, status, score: 5 });
  const { levels, notTaken } = resultsByLevel(
    [attempt(1, 'submitted'), attempt(2, 'auto_submitted'), attempt(3, 'started'), attempt(4, 'assigned')],
    { 1: 10 },
  );
  assert.deepEqual(levels[0].rows.map((r) => r.studentId).sort(), [1, 2]);
  assert.deepEqual(notTaken.map((r) => r.studentId).sort(), [3, 4]);
});
