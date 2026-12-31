// AOS26: one new exam time for many students, all of them or none (review of
// 31 Dec 2026, card 72). Needs a real, migrated Postgres.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

import { skip, testWorld } from './helpers/world.js';

let w;
before(async () => {
  if (!skip) w = await testWorld('movemany');
});
after(() => w?.close());

test('three students move together, and a stranger among them stops all', { skip }, async () => {
  const competitionId = await w.competition(await w.owner());
  const enter = async (academyId, paid) =>
    Number(
      await w.insert('registrations', {
        competition_id: competitionId,
        academy_id: academyId,
        student_id: await w.student(academyId),
        slot: 10,
        level: 2,
        paid,
      }),
    );
  const id = await w.academy();
  const mine = [await enter(id, true), await enter(id, false), await enter(id, true)];
  const stranger = await enter(await w.academy(), true);
  const move = (registrationIds, slot = 11) =>
    w.asAcademy(id).put(`/competitions/${competitionId}/registrations`, { registrationIds, slot });
  const slots = async () =>
    (await w.query(`SELECT slot FROM registrations WHERE id = ANY($1) ORDER BY id`, [mine])).rows.map(
      (r) => r.slot,
    );

  assert.equal((await move([mine[0], stranger, mine[2]])).status, 404);
  assert.equal((await move(mine, 23)).status, 400, 'not a time of this competition');
  assert.equal((await move([])).status, 400);
  assert.deepEqual(await slots(), [10, 10, 10], 'nobody moved');

  const done = await move(mine);
  assert.deepEqual([done.status, done.body], [200, { ok: true, moved: 3, slot: 11 }]);
  assert.deepEqual(await slots(), [11, 11, 11]);
  assert.equal((await move(mine)).body.moved, 0, 'they are there already');
  const told = await w.query(
    `SELECT count(*)::int AS n FROM notification_logs WHERE academy_id = $1 AND trigger = 'competition_exam_details'`,
    [id],
  );
  assert.equal(told.rows[0].n, 2, 'the families of the two paid ones, once');
});
