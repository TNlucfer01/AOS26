// AOS26: the clock (services/clock.js) and the pace of many messages (atPace). No DB.

import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { attempt, everyMinute, sharedRun } from '../services/clock.js';
import { atPace } from '../utils/atPace.js';

const soon = () => new Promise((resolve) => setImmediate(resolve));

test('whoever asks while it runs gets that run; after it, a new one starts', async () => {
  let runs = 0;
  let finish;
  const check = sharedRun((name) => {
    runs += 1;
    return new Promise((resolve) => {
      finish = () => resolve(`${name}'s run`);
    });
  });
  const [first, second] = [check('Anu'), check('Ravi')];
  await soon();
  finish();
  assert.deepEqual(await Promise.all([first, second]), ["Anu's run", "Anu's run"]);
  assert.equal(runs, 1);
  const third = check('Ravi');
  await soon();
  finish();
  assert.equal(await third, "Ravi's run");
});

test('a run that fails, even at once, does not block the next', async () => {
  let runs = 0;
  const check = sharedRun(() => {
    runs += 1;
    if (runs === 1) throw new Error('no database');
    return 'fine';
  });
  await assert.rejects(check(), /no database/);
  assert.equal(await check(), 'fine');
});

test('every minute each job runs in order, also after one that failed', async (t) => {
  t.after(() => mock.timers.reset());
  mock.timers.enable({ apis: ['setInterval'] });
  mock.method(console, 'error', () => {});
  t.after(() => mock.restoreAll());
  const done = [];
  everyMinute({
    first: () => done.push('first'),
    broken: async () => {
      throw new Error('no');
    },
    last: () => done.push('last'),
  });
  assert.deepEqual(done, [], 'not at once');
  for (let minute = 0; minute < 2; minute += 1) {
    mock.timers.tick(60_000);
    for (let i = 0; i < 5; i += 1) await soon();
  }
  assert.deepEqual(done, ['first', 'last', 'first', 'last']);
  assert.equal(await attempt('a good job', () => {}), true);
});

test('many families: a few at a time, everybody once, answers in order', async () => {
  let now = 0;
  let most = 0;
  const families = Array.from({ length: 23 }, (_, i) => i);
  const answers = await atPace(families, async (family) => {
    now += 1;
    most = Math.max(most, now);
    await soon();
    now -= 1;
    return family * 2;
  });
  assert.equal(most, 5);
  assert.deepEqual(
    answers,
    families.map((f) => f * 2),
  );
  assert.deepEqual(await atPace([], () => assert.fail('nobody to send to')), []);
});
