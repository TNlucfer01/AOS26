// AOS26: which Limit overrides can be undone (card 14).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canUndoOverride } from '../services/limitUndo.js';

const change = (id, field, more = {}) => ({
  id: String(id), // Postgres gives a bigint as text
  field,
  old_value: '100',
  new_value: '150',
  undone_at: null,
  undoes_override_id: null,
  ...more,
});
const NOW = { studentLimit: 150, studentsUsed: 0, creditsTotal: 150, creditsSpokenFor: 0 };
const ask = (override, others = [], now = {}) =>
  canUndoOverride(override, { overrides: [override, ...others], ...NOW, ...now });
const answer = (...args) => ask(...args).code ?? 'ok';

test('the latest change of a limit can be undone, whatever happened to the other limits', () => {
  assert.equal(answer(change(9, 'student_limit'), [change(10, 'credits_total')]), 'ok');
  assert.equal(answer(change(10, 'student_limit'), [change(9, 'student_limit')]), 'ok');
});

test('refused: undone already, an undo itself, or not the latest', () => {
  assert.equal(answer(change(1, 'student_limit', { undone_at: new Date() })), 'ALREADY_UNDONE');
  assert.equal(answer(change(2, 'student_limit', { undoes_override_id: '1' })), 'IS_UNDO');
  assert.equal(answer(change(9, 'student_limit'), [change(10, 'student_limit')]), 'NOT_LATEST');
});

test('credits can go back only while what is left still covers used and held ones', () => {
  assert.equal(answer(change(1, 'credits_total'), [], { creditsSpokenFor: 100 }), 'ok');
  assert.equal(answer(change(1, 'credits_total'), [], { creditsSpokenFor: 101 }), 'CREDITS_USED');
  assert.equal(answer(change(1, 'student_limit'), [], { creditsSpokenFor: 101 }), 'ok');
});

test('the student limit never goes back below the students there now', () => {
  assert.equal(answer(change(1, 'student_limit'), [], { studentsUsed: 100 }), 'ok');
  assert.equal(answer(change(1, 'student_limit'), [], { studentsUsed: 101 }), 'STUDENTS_DONT_FIT');
});

test('an undo takes back what the change added, so an Add-on bought since stays', () => {
  const withAddon = { studentLimit: 200, creditsTotal: 650 };
  assert.equal(ask(change(1, 'student_limit'), [], withAddon).value, 150);
  assert.equal(ask(change(1, 'credits_total'), [], withAddon).value, 600);
  assert.equal(
    ask(change(1, 'plan_ends_at', { old_value: '2027-01-31T18:29:59.000Z' })).value,
    '2027-01-31T18:29:59.000Z',
  );
});

test('a change that added nothing to a later plan or package can’t be undone', () => {
  const renewed = { plan_since: true, package_since: true };
  for (const field of ['student_limit', 'credits_total', 'plan_ends_at']) {
    assert.equal(answer(change(1, field, renewed)), 'PLAN_SINCE', field);
  }
  const moved = { package_since: true };
  assert.equal(answer(change(1, 'student_limit', moved)), 'PACKAGE_SINCE');
  assert.equal(answer(change(1, 'credits_total', moved)), 'ok');
  assert.equal(answer(change(1, 'plan_ends_at', moved)), 'ok');
});

test('an end date that was not there before can’t be put back', () => {
  assert.equal(answer(change(1, 'plan_ends_at', { old_value: null })), 'NO_OLD_VALUE');
});
