// AOS26: fast tests for the pure level and question rules (no DB).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isLevel, levelName, questionInput } from '../services/question.rules.js';

test('levels run from Pre-level (0) to Level 8', () => {
  assert.equal(levelName(0), 'Pre-level');
  assert.equal(levelName(8), 'Level 8');
  assert.equal(isLevel(9), false);
});

test('a right question comes back with the exact answer', () => {
  const q = questionInput({ level: 8, type: 'divide', numbers: [10, 3], answer: 3.3333 });
  assert.deepEqual(q, { level: 8, type: 'divide', numbers: [10, 3], answer: 3.3333 });
});

test('a wrong answer is named on the answer box', () => {
  assert.throws(
    () => questionInput({ level: 1, type: 'multiply', numbers: [12, 12], answer: 140 }),
    (err) => err.code === 'WRONG_ANSWER' && err.field === 'answer',
  );
});

test('decimals only in Level 8 add/subtract', () => {
  assert.ok(questionInput({ level: 8, type: 'add_sub', numbers: [1.25, 2.5], answer: 3.75 }));
  // Large ones too (review of 31 Dec 2026, card 50), but never a third decimal.
  for (const n of [1234567.89, 0.07, 1.1, 99999.99, 999999998.99]) {
    assert.ok(questionInput({ level: 8, type: 'add_sub', numbers: [n, 1], answer: n + 1 }), String(n));
  }
  assert.throws(
    () => questionInput({ level: 8, type: 'add_sub', numbers: [1234567.891, 1], answer: 1234568.891 }),
    (err) => err.field === 'numbers',
  );
  assert.throws(
    () => questionInput({ level: 7, type: 'add_sub', numbers: [1.25, 2.5], answer: 3.75 }),
    (err) => err.field === 'numbers',
  );
});

test('dividing by 0 is refused', () => {
  assert.throws(
    () => questionInput({ level: 3, type: 'divide', numbers: [5, 0], answer: 0 }),
    (err) => err.field === 'numbers',
  );
});

test('a sum whose answer the number pad has no keys for is refused', () => {
  const refusal = (level, type, numbers, answer) => {
    try {
      questionInput({ level, type, numbers, answer });
      return null;
    } catch (err) {
      return [err.code, err.field, err.message];
    }
  };
  const refused = (words) => ['CANT_BE_TYPED', 'numbers', words];
  // Nine digits before the point fit, whatever comes after it.
  assert.equal(refusal(8, 'add_sub', [999999999, 0.75], 999999999.75), null);
  assert.deepEqual(
    refusal(5, 'divide', [10, 4], 2.5),
    refused('The answer is 2.5. Only Level 8 answers can have decimals. Change the sum.'),
  );
  assert.deepEqual(
    refusal(2, 'add_sub', [5, -8], -3),
    refused("The answer is -3. Students can't type an answer below 0. Change the sum."),
  );
  assert.deepEqual(
    refusal(7, 'multiply', [99_999, 99_999], 9_999_800_001),
    refused("The answer is 9999800001. Students can't type an answer of more than 9 digits. Change the sum."),
  );
  // These can be typed.
  assert.equal(refusal(8, 'divide', [10, 4], 2.5), null);
  assert.equal(refusal(5, 'divide', [12, 4], 3), null);
  assert.equal(refusal(2, 'add_sub', [5, -5], 0), null);
  assert.equal(refusal(7, 'multiply', [999_999_999, 1], 999_999_999), null);
});
