// AOS26: column sorting for the lists with pages (client ask, 14 Dec).
import test from 'node:test';
import assert from 'node:assert/strict';
import { orderBySql, sortParam, textColumn } from '../utils/sort.js';

const COLUMNS = { name: 'lower(s.name)', level: 's.level' };

test('sortParam reads a column and a direction', () => {
  assert.deepEqual(sortParam({ sort: 'name', dir: 'desc' }), { key: 'name', dir: 'desc' });
  assert.deepEqual(sortParam({ sort: 'name' }), { key: 'name', dir: 'asc' });
  assert.deepEqual(sortParam({ sort: 'name', dir: 'sideways' }), { key: 'name', dir: 'asc' });
});

test('sortParam ignores anything that is not a plain column key', () => {
  assert.equal(sortParam({}), undefined);
  assert.equal(sortParam({ sort: 'name; DROP TABLE students' }), undefined);
  assert.equal(sortParam({ sort: ['name', 'level'] }), undefined);
  assert.equal(sortParam({ sort: 'x'.repeat(41) }), undefined);
});

test('orderBySql uses the list column, the direction, then the tie-break', () => {
  assert.equal(
    orderBySql({ key: 'level', dir: 'desc' }, COLUMNS, 'lower(s.name), s.id', 's.id'),
    's.level DESC NULLS LAST, s.id',
  );
  assert.equal(
    orderBySql({ key: 'name', dir: 'asc' }, COLUMNS, 'lower(s.name), s.id', 's.id'),
    'lower(s.name) ASC NULLS LAST, s.id',
  );
});

test('orderBySql keeps the normal order for no sort or an unknown column', () => {
  assert.equal(orderBySql(undefined, COLUMNS, 'lower(s.name), s.id', 's.id'), 'lower(s.name), s.id');
  assert.equal(orderBySql({ key: 'password', dir: 'asc' }, COLUMNS, 'normal', 's.id'), 'normal');
  assert.equal(orderBySql({ key: 'toString', dir: 'asc' }, COLUMNS, 'normal', 's.id'), 'normal');
});

test('textColumn makes empty text blank, so it sorts last both ways (D-80)', () => {
  assert.equal(textColumn('lower(s.email)'), "nullif(lower(s.email), '')");
  const columns = { email: textColumn('lower(s.email)') };
  assert.equal(
    orderBySql({ key: 'email', dir: 'desc' }, columns, 'normal', 's.id'),
    "nullif(lower(s.email), '') DESC NULLS LAST, s.id",
  );
});
