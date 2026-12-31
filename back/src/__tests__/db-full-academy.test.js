// AOS26: an academy with no free student place is not offered for a new
// student (review of 31 Dec 2026, card 22). Needs a real, migrated Postgres.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

import { skip, testWorld } from './helpers/world.js';

let w;
before(async () => {
  if (!skip) w = await testWorld('full');
});
after(() => w?.close());

test('the pick list and the academy page say it is full, in the words of the refusal', { skip }, async () => {
  const owner = w.asOwner(await w.owner());
  const id = await w.academy({ name: `Full ${w.stamp}`, student_limit: 2 });
  await w.student(id);
  await w.student(id, { status: 'archived', archived_at: new Date().toISOString() }); // holds no place
  const answer = async () =>
    (await owner.get('/academies/names')).body.academies.find((a) => a.id === id).actions.addStudent;
  assert.deepEqual(await answer(), { ok: true }, 'one place is free');

  await w.student(id, { status: 'waiting_approval' });
  const reason = `Full ${w.stamp} has used all 2 student places. Raise the limit or change package first.`;
  assert.deepEqual(await answer(), { ok: false, reason });
  assert.deepEqual((await owner.get(`/academies/${id}`)).body.academy.actions.addStudent, {
    ok: false,
    reason,
  });

  const refused = await owner.post('/students', {
    academyId: id,
    name: 'Devi',
    fatherName: 'Ravi',
    motherName: 'Uma',
    parentPhone: '9876543210',
    whatsapp: '9876543210',
    email: 'devi@test.local',
    level: 1,
  });
  assert.equal(refused.status, 409);
  assert.equal(refused.body.error.message, reason);
});
