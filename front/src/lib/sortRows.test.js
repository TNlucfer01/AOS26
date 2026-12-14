import test from 'node:test';
import assert from 'node:assert/strict';
import { compareValues, nextSort, sortRows } from './sortRows.js';

const byV = (r) => r.v;

test('numbers sort as numbers, both ways', () => {
  const rows = [{ v: 10 }, { v: 2 }, { v: 33 }];
  assert.deepEqual(sortRows(rows, byV, 'asc').map(byV), [2, 10, 33]);
  assert.deepEqual(sortRows(rows, byV, 'desc').map(byV), [33, 10, 2]);
});

test('text sorts like a person reads it, ignoring case', () => {
  const rows = [{ v: 'Level 10' }, { v: 'level 2' }, { v: 'Abacus' }];
  assert.deepEqual(sortRows(rows, byV, 'asc').map(byV), ['Abacus', 'level 2', 'Level 10']);
});

test('ISO dates and Date objects sort by time', () => {
  const rows = [{ v: '2026-12-14T08:00:00Z' }, { v: '2026-02-01T00:00:00Z' }, { v: '2026-11-30' }];
  assert.deepEqual(sortRows(rows, byV, 'asc').map(byV), [
    '2026-02-01T00:00:00Z',
    '2026-11-30',
    '2026-12-14T08:00:00Z',
  ]);
  assert.ok(compareValues(new Date('2026-01-02'), new Date('2026-01-01')) > 0);
});

test('empty cells go last in both directions', () => {
  const rows = [{ v: null }, { v: 'b' }, { v: '—' }, { v: 'a' }, { v: undefined }];
  assert.deepEqual(sortRows(rows, byV, 'asc').map(byV).slice(0, 2), ['a', 'b']);
  assert.deepEqual(sortRows(rows, byV, 'desc').map(byV).slice(0, 2), ['b', 'a']);
});

test('equal values keep their order, and the input is not changed', () => {
  const rows = [
    { v: 1, id: 'x' },
    { v: 1, id: 'y' },
    { v: 0, id: 'z' },
  ];
  assert.deepEqual(
    sortRows(rows, byV, 'asc').map((r) => r.id),
    ['z', 'x', 'y'],
  );
  assert.deepEqual(
    rows.map((r) => r.id),
    ['x', 'y', 'z'],
  );
});

test('a header click goes ascending, descending, then normal order', () => {
  const asc = nextSort(null, 'name');
  assert.deepEqual(asc, { key: 'name', dir: 'asc' });
  const desc = nextSort(asc, 'name');
  assert.deepEqual(desc, { key: 'name', dir: 'desc' });
  assert.equal(nextSort(desc, 'name'), null);
  assert.deepEqual(nextSort(desc, 'date'), { key: 'date', dir: 'asc' });
});
