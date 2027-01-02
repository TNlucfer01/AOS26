// AOS26: one tick for all the unpaid students of an academy (D-103).
import test from 'node:test';
import assert from 'node:assert/strict';
import { tickAcademy, unpaidByAcademy } from './unpaidByAcademy.js';

const reg = (id, academyId, academyName, paid = false) => ({ id, academyId, academyName, paid });

test('unpaid students, academy by academy, in order of name', () => {
  const list = [
    reg(1, 8, 'Sunrise'),
    reg(2, 7, 'Bright'),
    reg(3, 8, 'Sunrise', true),
    reg(4, 8, 'Sunrise'),
    reg(5, 9, 'Paid Already', true),
  ];
  assert.deepEqual(unpaidByAcademy(list), [
    { academyId: 7, academyName: 'Bright', ids: [2] },
    { academyId: 8, academyName: 'Sunrise', ids: [1, 4] },
  ]);
});

test('a tick takes all of an academy, also when some were ticked; the next one drops them', () => {
  assert.deepEqual(tickAcademy([2], [1, 4]), [2, 1, 4]);
  assert.deepEqual(tickAcademy([2, 4], [1, 4]), [2, 1, 4]);
  assert.deepEqual(tickAcademy([2, 1, 4], [1, 4]), [2]);
});
