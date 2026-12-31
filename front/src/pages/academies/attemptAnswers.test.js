// AOS26: the Student answers page's filter counts and slowest questions.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { answerTabs, slowPositions } from './attemptAnswers.js';

const q = (position, result, timeTakenMs) => ({ position, result, timeTakenMs });
const questions = [
  q(1, 'right', 5000),
  q(2, 'wrong', 9000),
  q(3, 'skipped', null),
  q(4, 'right', 5000),
  q(5, 'right', 7000),
];

test('each tab says how many questions it has', () => {
  assert.deepEqual(
    answerTabs(questions).map((t) => t.label),
    ['All 5', 'Right 3', 'Wrong 1', 'Skipped 1'],
  );
});

test('the 3 slowest: no time never counts, and the earlier one wins a tie', () => {
  assert.deepEqual(slowPositions(questions), [2, 5, 1]);
  assert.deepEqual(slowPositions([q(1, 'skipped', null)]), []);
});
