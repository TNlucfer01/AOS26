// AOS26: which Limit overrides can be undone (card 14).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canUndoOverride } from '../services/limitUndo.js';

const change = (id, field, more = {}) => ({
  id: String(id), // Postgres gives a bigint as text
  field,
  old_value: '100',
  undone_at: null,
  undoes_override_id: null,
  ...more,
});
const answer = (override, others = [], creditsSpokenFor = 0) =>
  canUndoOverride(override, { overrides: [override, ...others], creditsSpokenFor }).code ?? 'ok';

test('the latest change of a limit can be undone, whatever happened to the other limits', () => {
  assert.equal(answer(change(9, 'student_limit'), [change(10, 'credits_total')]), 'ok');
  assert.equal(answer(change(10, 'student_limit'), [change(9, 'student_limit')]), 'ok');
});

test('refused: undone already, an undo itself, or not the latest', () => {
  assert.equal(answer(change(1, 'student_limit', { undone_at: new Date() })), 'ALREADY_UNDONE');
  assert.equal(answer(change(2, 'student_limit', { undoes_override_id: '1' })), 'IS_UNDO');
  assert.equal(answer(change(9, 'student_limit'), [change(10, 'student_limit')]), 'NOT_LATEST');
});

test('credits can go back only while the old total still covers used and held ones', () => {
  assert.equal(answer(change(1, 'credits_total'), [], 100), 'ok');
  assert.equal(answer(change(1, 'credits_total'), [], 101), 'CREDITS_USED');
  assert.equal(answer(change(1, 'student_limit'), [], 101), 'ok');
});

test('an end date that was not there before can’t be put back', () => {
  assert.equal(answer(change(1, 'plan_ends_at', { old_value: null })), 'NO_OLD_VALUE');
});
