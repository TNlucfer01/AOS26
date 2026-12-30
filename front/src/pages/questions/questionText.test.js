// AOS26: a question on one line, as the Questions to check card shows it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { questionText } from './questionText.js';

test('each type is written with its own sign', () => {
  assert.equal(questionText({ type: 'add_sub', numbers: [12, -5, 3] }), '12 − 5 + 3');
  assert.equal(questionText({ type: 'add_sub', numbers: [-2, 7.5] }), '−2 + 7.5');
  assert.equal(questionText({ type: 'multiply', numbers: [12, 4] }), '12 × 4');
  assert.equal(questionText({ type: 'divide', numbers: [12, 4] }), '12 ÷ 4');
});
