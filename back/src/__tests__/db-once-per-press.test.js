// AOS26: the Academy app's second try of a press gets the first one's answer
// (review of 31 Dec 2026, card 17). Needs a real, migrated Postgres.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

import { skip, testWorld } from './helpers/world.js';

let w;
before(async () => {
  if (!skip) w = await testWorld('press');
});
after(() => w?.close());

const devi = {
  name: 'Devi',
  fatherName: 'Ravi',
  motherName: 'Uma',
  parentPhone: '9876543210',
  whatsapp: '9876543210',
  email: 'devi@test.local',
  level: 1,
};
const count = async (sql, id) => (await w.query(`SELECT count(*)::int AS n FROM ${sql}`, [id])).rows[0].n;

test('an announcement pressed again after no answer reaches each family once', { skip }, async () => {
  const id = await w.academy();
  await w.students(id, 3);
  const send = (key) =>
    w.asAcademy(id).post('/announcements', { text: 'No class today.' }).set('X-Press-Key', key);

  // The second try comes while the first is still being sent, and one after it.
  const [first, second] = await Promise.all([send('k1'), send('k1')]);
  const third = await send('k1');
  assert.equal(first.status, 201, JSON.stringify(first.body));
  for (const again of [second, third]) {
    assert.deepEqual([again.status, again.body], [first.status, first.body]);
  }
  const rows = `notification_logs WHERE trigger = 'announcement' AND academy_id = $1`;
  assert.equal(await count(rows, id), 3);

  // The same words meant a second time are a new press.
  assert.equal((await send('k2')).status, 201);
  assert.equal(await count(rows, id), 6);
});

test(
  'a student added twice by one press is one student; a refusal can be tried again',
  { skip },
  async () => {
    const id = await w.academy({ student_limit: 1 });
    const other = await w.academy();
    const add = (academyId, key, body = devi) =>
      w.asAcademy(academyId).post('/students', body).set('X-Press-Key', key);

    assert.equal((await add(id, 'a', { ...devi, name: '' })).status, 400);
    const [first, again] = [await add(id, 'a'), await add(id, 'a')];
    assert.equal(first.status, 201, JSON.stringify(first.body));
    assert.deepEqual(again.body, first.body);
    assert.equal(await count('students WHERE academy_id = $1', id), 1);

    // Another academy's press is never answered with this one's.
    assert.equal((await add(other, 'a')).status, 201);
    assert.equal(await count('students WHERE academy_id = $1', other), 1);
  },
);
