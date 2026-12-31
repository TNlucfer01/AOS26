// AOS26: nobody sees a certificate, or its rank, before the results are
// released (review of 31 Dec 2026, card 9). Skipped unless AOS26_DB_TEST=1.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { skip, testWorld } from './helpers/world.js';

let world;
let owner;
let academyId;
let studentId;
let compId;

before(async () => {
  if (skip) return;
  world = await testWorld('CERT');
  const ownerId = await world.owner();
  owner = world.asOwner(ownerId);
  academyId = await world.academy();
  studentId = await world.student(academyId);
  compId = Number(await world.competition(ownerId, { feePerStudentPaise: 0 }));
  const entered = await owner.post(`/competitions/${compId}/registrations`, {
    registrations: [{ studentId, slot: 10 }],
  });
  assert.equal(entered.status, 201, JSON.stringify(entered.body));
  // The exam is over and marked; the Owner has not released the results.
  const { rows } = await world.query(`SELECT id FROM registrations WHERE competition_id = $1`, [compId]);
  await world.insert('competition_attempts', {
    registration_id: rows[0].id,
    status: 'marked',
    started_at: new Date(),
    submitted_at: new Date(),
    score: 1,
    rank_in_level: 1,
  });
  await world.query(`UPDATE competitions SET status = 'marked', marked_at = now() WHERE id = $1`, [compId]);
});
after(() => world?.close());

const print = () => owner.post(`/competitions/${compId}/certificates`, {});
const inApp = async () => (await world.asAcademy(academyId).get(`/students/${studentId}`)).body.certificates;

test(
  'before the release: nothing is printed or saved, and the Academy app gets nothing',
  { skip },
  async () => {
    const res = await print();
    assert.equal(res.status, 409, JSON.stringify(res.body));
    assert.equal(res.body.error.code, 'NOT_RELEASED');
    assert.deepEqual(await inApp(), []);

    // One saved by the page before this rule stays hidden too.
    await world.query(
      `INSERT INTO certificates (competition_attempt_id)
     SELECT ca.id FROM competition_attempts ca JOIN registrations r ON r.id = ca.registration_id
      WHERE r.competition_id = $1 ON CONFLICT DO NOTHING`,
      [compId],
    );
    assert.deepEqual(await inApp(), []);
  },
);

test('after the release: printed, and in the Academy app', { skip }, async () => {
  assert.equal((await owner.put(`/competitions/${compId}/release`, { at: 'now' })).status, 200);
  const res = await print();
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.certificates.length, 1);
  assert.equal((await inApp()).length, 1);
});
