// AOS26: the Owner changes a Competition's fee to ₹0 after students are
// registered (#206), on a REAL Postgres. Skipped unless AOS26_DB_TEST=1.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { skip, testWorld } from './helpers/world.js';

let world;
let owner;
let academyId;

before(async () => {
  if (skip) return;
  world = await testWorld('FZ');
  owner = world.asOwner(await world.owner());
  academyId = await world.academy();
});
after(() => world?.close());

/** An open Competition at ₹118 with two unpaid entries, and a way to edit it. */
async function competitionWithEntries() {
  const id = await world.competition(await world.owner());
  const studentIds = await world.students(academyId, 2);
  const made = await owner.post(`/competitions/${id}/registrations`, {
    registrations: studentIds.map((studentId) => ({ studentId, slot: 10 })),
  });
  assert.equal(made.status, 201, JSON.stringify(made.body));
  const { competition } = (await owner.get(`/competitions/${id}`)).body;
  const edit = async (changes) => {
    const res = await owner.put(`/competitions/${id}`, { ...competition, ...changes });
    assert.equal(res.status, 200, JSON.stringify(res.body));
  };
  const entries = async () =>
    (await world.query('SELECT id, paid FROM registrations WHERE competition_id = $1', [id])).rows;
  const examDetails = async () =>
    (
      await world.query(
        `SELECT student_id FROM notification_logs WHERE trigger = 'competition_exam_details' AND student_id = ANY($1)`,
        [studentIds],
      )
    ).rows.length;
  return { id, edit, entries, examDetails };
}

test('a fee changed to ₹0 keeps the entries: paid, told once, and given a Paper', { skip }, async () => {
  const { id, edit, entries, examDetails } = await competitionWithEntries();
  await edit({ feePerStudentPaise: 0 });
  assert.deepEqual(
    (await entries()).map((r) => r.paid),
    [true, true],
  );
  assert.equal(await examDetails(), 2);

  await edit({ feePerStudentPaise: 0, seats: 40 }); // another save tells nobody again
  assert.equal(await examDetails(), 2);

  const { rows } = await world.query('SELECT exam_opens_at FROM competitions WHERE id = $1', [id]);
  const { tickCompetitions } = await import('../services/competition.lifecycle.js');
  await tickCompetitions(new Date(new Date(rows[0].exam_opens_at).getTime() + 60_000));
  assert.equal((await entries()).length, 2);
  const papers = await world.query(
    'SELECT count(DISTINCT registration_id)::int AS n FROM competition_papers WHERE competition_id = $1',
    [id],
  );
  assert.equal(papers.rows[0].n, 2);
});

test('a fee changed to another amount leaves the entries unpaid', { skip }, async () => {
  const { edit, entries, examDetails } = await competitionWithEntries();
  await edit({ feePerStudentPaise: 5900 });
  assert.deepEqual(
    (await entries()).map((r) => r.paid),
    [false, false],
  );
  assert.equal(await examDetails(), 0);
});
