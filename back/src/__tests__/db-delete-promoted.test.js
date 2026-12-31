// AOS26: a promoted student with no tests can be deleted, as their page says,
// and their promotion certificate goes too (review of 31 Dec 2026, card 5).
// Skipped unless AOS26_DB_TEST=1.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { skip, testWorld } from './helpers/world.js';

let world;
before(async () => {
  if (!skip) world = await testWorld('DEL');
});
after(() => world?.close());

test('promote a student, then delete them', { skip }, async () => {
  const academyId = await world.academy();
  const [anu, ravi] = await world.students(academyId, 2);
  const api = world.asAcademy(academyId);
  const promoted = await api.post('/promote', { studentIds: [anu, ravi], reason: 'Passed the test' });
  assert.ok(promoted.status < 300, JSON.stringify(promoted.body));
  const certificatesOf = async (id) =>
    (
      await world.query(
        `SELECT count(*)::int AS n FROM certificates c JOIN promotions p ON p.id = c.promotion_id
          WHERE p.student_id = $1`,
        [id],
      )
    ).rows[0].n;
  assert.equal(await certificatesOf(anu), 1);

  const page = (await api.get(`/students/${anu}`)).body;
  assert.equal(page.canDelete.ok, true);
  const res = await api.delete(`/students/${anu}`, { confirmName: page.student.name });
  assert.ok(res.status < 300, JSON.stringify(res.body));
  assert.equal((await api.get(`/students/${anu}`)).status, 404);
  assert.equal(await certificatesOf(ravi), 1, 'the other one keeps theirs');
});
