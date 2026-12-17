// AOS26: the website's sort rules, tested the way the table uses them: each
// cell becomes a sortKey(), and DataTables orders the keys with
// compareSortKeys() (D-80).
import test from 'node:test';
import assert from 'node:assert/strict';
import { compareSortKeys, compareValues, nextSort, sortKey } from './sortRows.js';

/** Sorts cell values the way Table.jsx does. Array sort keeps ties in order. */
const sortCells = (values, dir) =>
  values
    .map((value) => ({ value, key: sortKey(value) }))
    .sort((x, y) => compareSortKeys(x.key, y.key, dir))
    .map((x) => x.value);

test('numbers sort as numbers, both ways', () => {
  assert.deepEqual(sortCells([10, 2, 33], 'asc'), [2, 10, 33]);
  assert.deepEqual(sortCells([10, 2, 33], 'desc'), [33, 10, 2]);
});

test('text sorts like a person reads it, ignoring case', () => {
  assert.deepEqual(sortCells(['Level 10', 'level 2', 'Abacus'], 'asc'), ['Abacus', 'level 2', 'Level 10']);
});

test('ISO dates and Date objects sort by time', () => {
  assert.deepEqual(sortCells(['2026-12-14T08:00:00Z', '2026-02-01T00:00:00Z', '2026-11-30'], 'asc'), [
    '2026-02-01T00:00:00Z',
    '2026-11-30',
    '2026-12-14T08:00:00Z',
  ]);
  const later = new Date('2026-01-02');
  const earlier = new Date('2026-01-01');
  assert.deepEqual(sortCells([later, earlier], 'asc'), [earlier, later]);
  assert.ok(compareValues(later, earlier) > 0);
});

test('a date sorts by time, not by its text', () => {
  // A time with a zone orders by the moment it names, not by its letters.
  assert.equal(sortKey('2026-12-14T08:00:00+05:30'), `n:${Date.parse('2026-12-14T02:30:00Z')}`);
});

test('empty cells go last in both directions', () => {
  const cells = [null, 'b', '—', 'a', undefined, ''];
  assert.deepEqual(sortCells(cells, 'asc').slice(0, 2), ['a', 'b']);
  assert.deepEqual(sortCells(cells, 'desc').slice(0, 2), ['b', 'a']);
  for (const empty of [null, undefined, '', '—', Number.NaN, new Date('nope')]) {
    assert.equal(sortKey(empty), 'e:');
  }
});

test('true and false sort as 1 and 0', () => {
  assert.deepEqual(sortCells([true, false], 'asc'), [false, true]);
});

test('equal values keep their order', () => {
  const rows = [
    { v: 1, id: 'x' },
    { v: 1, id: 'y' },
    { v: 0, id: 'z' },
  ];
  const sorted = rows
    .map((row) => ({ row, key: sortKey(row.v) }))
    .sort((a, b) => compareSortKeys(a.key, b.key, 'asc'))
    .map((x) => x.row.id);
  assert.deepEqual(sorted, ['z', 'x', 'y']);
});

test('a header click goes ascending, descending, then normal order', () => {
  const asc = nextSort(null, 'name');
  assert.deepEqual(asc, { key: 'name', dir: 'asc' });
  const desc = nextSort(asc, 'name');
  assert.deepEqual(desc, { key: 'name', dir: 'desc' });
  assert.equal(nextSort(desc, 'name'), null);
  assert.deepEqual(nextSort(desc, 'date'), { key: 'date', dir: 'asc' });
});
