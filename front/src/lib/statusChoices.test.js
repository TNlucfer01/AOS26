// AOS26: the Status filters use the server's words, word for word (D-74, D-80).
import test from 'node:test';
import assert from 'node:assert/strict';
import { COMPETITION_STATUS_CHOICES, STUDENT_STATUS_CHOICES } from './statusChoices.js';
import { COMPETITION_STATUS_WORDS, STUDENT_STATUS_WORDS } from '../../../back/src/services/words.js';

/** Every status the server knows, with its words, and nothing else. */
function assertSameWords(choices, words) {
  const [all, ...rest] = choices;
  assert.deepEqual(all, { value: '', label: 'All statuses' });
  assert.deepEqual(Object.fromEntries(rest.map((c) => [c.value, c.label])), words);
  assert.equal(rest.length, Object.keys(words).length, 'no status is listed twice');
}

test('the Students filter matches the student status words', () => {
  assertSameWords(STUDENT_STATUS_CHOICES, STUDENT_STATUS_WORDS);
});

test('the Competitions filter matches the competition status words', () => {
  assertSameWords(COMPETITION_STATUS_CHOICES, COMPETITION_STATUS_WORDS);
});
