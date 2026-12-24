// AOS26: a list page's address bar (card 30).
import test from 'node:test';
import assert from 'node:assert/strict';
import { changeList, listFilters, pageInstead, readList } from './listAddress.js';

const address = (text) => new URLSearchParams(text);

test('reads the address, with the usual start when something is missing or wrong', () => {
  assert.deepEqual(readList(address(''), ['status']), {
    search: '',
    values: { status: '' },
    page: 1,
    pageSize: 25,
    sort: null,
  });
  const list = readList(address('search=anu&status=paid&page=3&pageSize=50&sort=name&dir=desc'), ['status']);
  assert.deepEqual(list, {
    search: 'anu',
    values: { status: 'paid' },
    page: 3,
    pageSize: 50,
    sort: { key: 'name', dir: 'desc' },
  });
  assert.equal(readList(address('page=-2')).page, 1);
  assert.equal(readList(address('page=x')).page, 1);
});

test('the API gets the filters and the sort, never the page', () => {
  const list = readList(address('search=anu&status=paid&level=&page=3&sort=name'), ['status', 'level']);
  assert.equal(String(listFilters(list)), 'search=anu&status=paid&sort=name&dir=asc');
});

test('another filter, sort, search or page length starts at page 1; a page keeps the rest', () => {
  const now = address('status=paid&page=3&sort=name&dir=asc');
  assert.equal(String(changeList(now, { page: 4 })), 'status=paid&sort=name&dir=asc&page=4');
  assert.equal(String(changeList(now, { status: '' })), 'sort=name&dir=asc');
  assert.equal(String(changeList(now, { sort: null })), 'status=paid');
  assert.equal(
    String(changeList(now, { sort: { key: 'date', dir: 'desc' } })),
    'status=paid&sort=date&dir=desc',
  );
  assert.equal(String(changeList(now, { pageSize: 50 })), 'status=paid&sort=name&dir=asc&pageSize=50');
  assert.equal(String(now), 'status=paid&page=3&sort=name&dir=asc', 'the old address is not touched');
});

test('an empty last page goes back to the last one with rows', () => {
  assert.equal(pageInstead({ page: 3, pageSize: 25, total: 50 }), 2);
  assert.equal(pageInstead({ page: 2, pageSize: 25, total: 0 }), 1);
  assert.equal(pageInstead({ page: 2, pageSize: 25, total: 26 }), null);
  assert.equal(pageInstead({ page: 1, pageSize: 25, total: 0 }), null);
});
