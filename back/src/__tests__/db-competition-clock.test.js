// AOS26: the Competition clock (review of 31 Dec 2026, card 3): everybody who
// asks at the opening minute shares one run, and one Competition that can't move
// doesn't stop the others. Skipped unless AOS26_DB_TEST=1.

import { test, before, after, mock } from 'node:test';
import assert from 'node:assert/strict';
import { indiaDay } from '../utils/indiaTime.js';
import { skip, testWorld } from './helpers/world.js';

/** Today at this time in India. */
const at = (time) => new Date(`${indiaDay(new Date())}T${time}:00+05:30`);

let world;
let ownerId;
let academyId;
let students;
before(async () => {
  if (skip) return;
  world = await testWorld('CLK');
  ownerId = await world.owner();
  academyId = await world.academy({ student_limit: 100 });
  students = await world.students(academyId, 40, { level: 2 });
  // Its own sums, so 3 can be drawn in many ways.
  for (let i = 0; i < 12; i += 1) {
    await world.insert('questions', { level: 2, type: 'add_sub', numbers: [i, 7000], answer: i + 7000 });
  }
  mock.timers.enable({ apis: ['Date'], now: at('10:01') });
});
after(async () => {
  mock.timers.reset();
  await world?.close();
});

/** This Competition gets 40 paid entries, and its exam opened a minute ago. */
async function openNow(id) {
  for (const studentId of students) {
    await world.insert('registrations', {
      competition_id: id,
      student_id: studentId,
      academy_id: academyId,
      level: 2,
      slot: 10,
      paid: true,
    });
  }
  await world.query(
    'UPDATE competitions SET exam_opens_at = $2, exam_closes_at = $3, question_count = 3 WHERE id = $1',
    [id, at('10:00'), at('12:00')],
  );
  return id;
}
const statusOf = async (id) =>
  (await world.query('SELECT status FROM competitions WHERE id = $1', [id])).rows[0].status;

// The in-memory database has one connection, so nothing can wait there: GitHub runs this one.
const skipWithoutPostgres = skip || (!process.env.DATABASE_URL && 'needs a real PostgreSQL (GitHub has one)');
test('30 requests at the opening minute wait for one run', { skip: skipWithoutPostgres }, async () => {
  const { pool } = await import('../config/db.js');
  const id = await openNow(await world.competition(ownerId));
  const owner = world.asOwner(ownerId);

  // Somebody holds the Competition for a moment, so the run has to wait.
  const holder = await pool.connect();
  await holder.query('BEGIN');
  await holder.query('SELECT 1 FROM aos26.competitions WHERE id = $1 FOR UPDATE', [id]);
  const asked = Array.from({ length: 30 }, () => owner.get('/competitions').then((res) => res.status));
  await new Promise((resolve) => setTimeout(resolve, 300));
  const waiting = (
    await holder.query(
      `SELECT count(*)::int AS n FROM pg_stat_activity
        WHERE datname = current_database() AND wait_event_type = 'Lock'`,
    )
  ).rows[0].n;
  await holder.query('COMMIT');
  holder.release();

  assert.deepEqual([...new Set(await Promise.all(asked))], [200]);
  assert.equal(waiting, 1, 'connections waiting for the same Competition');
  assert.equal(await statusOf(id), 'exam_live');
});

test('every student has a full Paper of their own', { skip }, async () => {
  const id = await openNow(await world.competition(ownerId));
  const { tickCompetitions } = await import('../services/competition.lifecycle.js');
  assert.equal(await tickCompetitions(), true);
  const { rows } = await world.query(
    `SELECT registration_id, count(*)::int AS n, min(position) AS first, max(position) AS last,
            count(DISTINCT copied_from_question_id)::int AS different,
            string_agg(copied_from_question_id::text, ',' ORDER BY position) AS paper
       FROM competition_papers WHERE competition_id = $1 GROUP BY registration_id`,
    [id],
  );
  assert.equal(rows.length, 40);
  for (const r of rows) assert.deepEqual([r.n, r.first, r.last, r.different], [3, 1, 3, 3]);
  assert.ok(new Set(rows.map((r) => r.paper)).size > 1, 'not one draw for all');
});

test('one Competition that cannot open does not stop the next, nor the pages', { skip }, async () => {
  // Made first: every call to a Competition route runs the clock.
  const [stuck, next] = [await world.competition(ownerId), await world.competition(ownerId)];
  await openNow(stuck);
  await openNow(next);
  await world.query(`
    CREATE FUNCTION no_papers() RETURNS trigger LANGUAGE plpgsql AS
      $$ BEGIN RAISE EXCEPTION 'no paper today'; END $$`);
  await world.query(`
    CREATE TRIGGER no_papers BEFORE INSERT ON competition_papers
      FOR EACH ROW WHEN (NEW.competition_id = ${Number(stuck)}) EXECUTE FUNCTION no_papers()`);
  try {
    assert.equal((await world.asOwner(ownerId).get('/competitions')).status, 200);
    assert.deepEqual([await statusOf(stuck), await statusOf(next)], ['registration_open', 'exam_live']);
  } finally {
    await world.query('DROP TRIGGER no_papers ON competition_papers');
    await world.query('DROP FUNCTION no_papers');
  }
});

// Marking looks at handed-in Papers only, and happens once.
test('a hand-in that fails at the end of the exam does not leave a student unmarked', { skip }, async () => {
  const id = await openNow(await world.competition(ownerId));
  const { tickCompetitions } = await import('../services/competition.lifecycle.js');
  assert.equal(await tickCompetitions(), true);
  const start = await world
    .asStudent(academyId, students[0])
    .post(`/competitions/${id}/start`, { phoneKey: 'k' });
  assert.equal(start.status, 200, JSON.stringify(start.body));

  mock.timers.setTime(at('12:01').getTime());
  await world.query(`
    CREATE FUNCTION no_hand_in() RETURNS trigger LANGUAGE plpgsql AS
      $$ BEGIN RAISE EXCEPTION 'no hand-in now'; END $$`);
  await world.query(`
    CREATE TRIGGER no_hand_in BEFORE UPDATE ON competition_attempts
      FOR EACH ROW WHEN (NEW.status = 'auto_submitted') EXECUTE FUNCTION no_hand_in()`);
  try {
    assert.equal(await tickCompetitions(), false);
  } finally {
    await world.query('DROP TRIGGER no_hand_in ON competition_attempts');
    await world.query('DROP FUNCTION no_hand_in');
  }
  await tickCompetitions();
  const { rows } = await world.query(
    `SELECT ca.status, ca.score, ca.rank_in_level
       FROM competition_attempts ca JOIN registrations r ON r.id = ca.registration_id
      WHERE r.competition_id = $1`,
    [id],
  );
  assert.deepEqual(rows, [{ status: 'marked', score: 0, rank_in_level: 1 }]);
  assert.equal(await statusOf(id), 'marked');
});
