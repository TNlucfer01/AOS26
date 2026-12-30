// AOS26: how every list builds its filters and reads them (cards 15 and 16).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { listFilter } from '../utils/listFilter.js';
import { levelParam, pageParams, pickedIds, searchParam } from '../utils/listParams.js';

test('a search finds the very text typed: % _ and \\ are not wildcards', () => {
  for (const [typed, param] of [
    ['anu', '%anu%'],
    ['50%', '%50\\%%'],
    ['a_b', '%a\\_b%'],
    ['a\\b', '%a\\\\b%'],
  ]) {
    const f = listFilter();
    f.search(typed, ['s.name', 's.roll_no']);
    assert.equal(f.where(), 'WHERE (s.name ILIKE $1 OR s.roll_no ILIKE $1)');
    assert.deepEqual(f.params, [param]);
  }
});

test('only what was picked is added, each value in its own place', () => {
  const f = listFilter();
  f.search('', ['s.name']);
  f.is('s.academy_id', undefined);
  assert.equal(f.where(), '');

  f.add(`s.status <> 'archived'`);
  f.is('s.level', 0); // Pre-level is a Level
  f.add('s.created_at BETWEEN ? AND ? + 1', '2026-12-01');
  const limit = f.place(500);
  assert.equal(
    f.where(),
    `WHERE s.status <> 'archived' AND s.level = $1 AND s.created_at BETWEEN $2 AND $2 + 1`,
  );
  assert.equal(limit, '$3');
  assert.deepEqual(f.params, [0, '2026-12-01', 500]);
});

const refused = (fn) => {
  try {
    fn();
  } catch (err) {
    return [err.status, err.code, err.field];
  }
  return 'fine';
};

test('Level: 0 to 8, or none for every Level; anything else is refused', () => {
  assert.equal(levelParam({}), undefined);
  assert.equal(levelParam({ level: '' }), undefined);
  assert.equal(levelParam({ level: '0' }), 0);
  assert.equal(levelParam({ level: 8 }), 8);
  for (const level of ['9', '-1', '1.5', 'x']) {
    assert.deepEqual(
      refused(() => levelParam({ level })),
      [400, 'BAD_LEVEL', 'level'],
    );
  }
});

test('search is trimmed and cut, and only ever text', () => {
  assert.equal(searchParam({ search: '  anu ' }), 'anu');
  assert.equal(searchParam({ search: 'x'.repeat(100) }).length, 80);
  assert.equal(searchParam({ search: ['a', 'b'] }), '');
  assert.equal(searchParam({}), '');
});

test('page: 1 when missing or wrong, with the rows to skip', () => {
  assert.deepEqual(pageParams({}), { page: 1, pageSize: 25, limit: 25, offset: 0 });
  assert.deepEqual(pageParams({ page: '3', pageSize: '10' }), {
    page: 3,
    pageSize: 10,
    limit: 10,
    offset: 20,
  });
  assert.equal(pageParams({ page: '-4' }).page, 1);
});

test('picked ids: each once; none, a wrong one or too many are refused', () => {
  const rule = { message: 'Choose at least one student.', field: 'studentIds', max: 2 };
  assert.deepEqual(pickedIds([3, '3', 4], rule), [3, 4]);
  for (const value of [undefined, [], [0], ['x'], [1, 2, 3]]) {
    assert.deepEqual(
      refused(() => pickedIds(value, rule)),
      [400, 'REQUIRED', 'studentIds'],
    );
  }
});
