import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deriveApiState, NOTHING_YET, startLoad } from './apiState.js';

/** A page that loads the way useApi does; each test answers its requests by hand. */
function page(options) {
  let settled = NOTHING_YET;
  let key = null;
  let attempt = 0;
  let drop = () => {};
  const requests = [];
  let clock = 0;
  function load() {
    drop();
    const get = () => new Promise((resolve, reject) => requests.push({ key, resolve, reject }));
    drop = startLoad(
      get,
      { key, attempt },
      (update) => {
        settled = update(settled);
      },
      () => clock,
    );
  }
  return {
    requests,
    open(next) {
      key = next;
      load();
    },
    reload() {
      attempt += 1;
      load();
    },
    clockSays: (time) => (clock = time),
    loadedAt: () => settled.at,
    shows: () => deriveApiState(settled, key, attempt, options),
  };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

test('loading, then the data', async () => {
  const p = page();
  assert.deepEqual(p.shows(), { data: null, error: null, loading: false });
  p.open('/a');
  assert.deepEqual(p.shows(), { data: null, error: null, loading: true });
  p.requests[0].resolve('A');
  await settle();
  assert.deepEqual(p.shows(), { data: 'A', error: null, loading: false });
});

test('another address never shows the old data, and a slow old answer is dropped', async () => {
  const p = page();
  p.open('/a');
  p.requests[0].resolve('A');
  await settle();
  p.open('/b');
  assert.deepEqual(p.shows(), { data: null, error: null, loading: true });
  p.open('/c');
  p.requests[2].resolve('C');
  await settle();
  p.requests[1].resolve('B, late');
  await settle();
  assert.equal(p.shows().data, 'C');
  p.open(null);
  assert.deepEqual(p.shows(), { data: null, error: null, loading: false });
});

test('keepOld: the old rows stay while the new ones load, but not after an error', async () => {
  const p = page({ keepOld: true });
  p.open('/a');
  p.requests[0].resolve('A');
  await settle();
  p.open('/a?level=2');
  assert.deepEqual(p.shows(), { data: 'A', error: null, loading: true });
  p.requests[1].reject(new Error('No internet.'));
  await settle();
  assert.deepEqual(p.shows(), { data: null, error: 'No internet.', loading: false });
});

test('Try again clears the error; a failed reload keeps the data it had', async () => {
  const p = page();
  p.open('/a');
  p.requests[0].reject(new Error('No internet.'));
  await settle();
  assert.equal(p.shows().error, 'No internet.');
  p.reload();
  assert.deepEqual(p.shows(), { data: null, error: null, loading: true });
  p.requests[1].resolve('A');
  await settle();
  p.reload();
  assert.deepEqual(p.shows(), { data: 'A', error: null, loading: true });
  p.requests[2].reject(new Error('No internet.'));
  await settle();
  assert.deepEqual(p.shows(), { data: 'A', error: 'No internet.', loading: false });
});

test('a dialog that is closed and opened again starts empty, also after a failed load', async () => {
  const p = page();
  p.open('/packages');
  p.requests[0].resolve('first answer');
  await settle();
  p.open(null); // closed
  p.open('/packages');
  assert.deepEqual(p.shows(), { data: null, error: null, loading: true });
  p.requests[1].reject(new Error('No internet.'));
  await settle();
  assert.deepEqual(p.shows(), { data: null, error: 'No internet.', loading: false });
});

test('it remembers when the data came, and a failed reload does not change that', async () => {
  const p = page();
  p.open('/a');
  assert.equal(p.loadedAt(), null);
  p.clockSays(1000);
  p.requests[0].resolve('A');
  await settle();
  assert.equal(p.loadedAt(), 1000);
  p.clockSays(2000);
  p.reload();
  p.requests[1].reject(new Error('No internet.'));
  await settle();
  assert.equal(p.loadedAt(), 1000);
  p.reload();
  p.requests[2].resolve('A, newer');
  await settle();
  assert.equal(p.loadedAt(), 2000);
});
