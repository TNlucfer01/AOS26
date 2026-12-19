// AOS26: Register students (app #14) on a REAL Postgres: two academies
// registering at once can't take more seats than the competition has.
// Skipped unless AOS26_DB_TEST=1.
//
// Run it against a throwaway local database, never the live one:
//   AOS26_DB_TEST=1 DATABASE_URL="postgres://postgres@localhost:5433/aos26dev?sslmode=disable" \
//   DATABASE_SSL=false node --test src/__tests__/db-academy-register.test.js

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';

const skip = process.env.AOS26_DB_TEST !== '1' && 'set AOS26_DB_TEST=1 and DATABASE_URL to run';
const stamp = Date.now() % 1_000_000;

let app;
let query;
let pool;
let signToken;
let ownerToken;

async function setup() {
  ({ query, pool } = await import('../config/db.js'));
  const { createApp } = await import('../app.js');
  ({ signToken } = await import('../middlewares/auth.js'));
  const { sessionLookups } = await import('../services/session.service.js');
  const owner = (
    await query(
      `INSERT INTO owners (name, email, password_hash) VALUES ('Seat owner', $1, 'x') RETURNING id`,
      [`seatowner${stamp}@test.local`],
    )
  ).rows[0].id;
  sessionLookups.owner = async (id) => (id === owner ? new Date('2026-01-01T00:00:00Z') : undefined);
  sessionLookups.academy = async () => new Date('2026-01-01T00:00:00Z');
  ownerToken = signToken({ sub: owner, role: 'owner' });
  app = createApp();
}

async function makeAcademy(n) {
  const { rows } = await query(
    `INSERT INTO academies (name, owner_name, phone, email, status, plan_ends_at)
     VALUES ($1, 'Ravi', $2, $3, 'active', now() + interval '30 days') RETURNING id`,
    [
      `Seat Academy ${stamp}-${n}`,
      `6${String(stamp * 10 + n).padStart(9, '4')}`,
      `seat${stamp}${n}@test.local`,
    ],
  );
  return Number(rows[0].id);
}

async function makeStudents(academyId, count) {
  const ids = [];
  for (let i = 0; i < count; i += 1) {
    const { rows } = await query(
      `INSERT INTO students (academy_id, name, level, roll_no, status)
       VALUES ($1, $2, 1, $3, 'active') RETURNING id`,
      [academyId, `Seat kid ${i}`, `SEAT${stamp}${academyId}${i}`],
    );
    ids.push(Number(rows[0].id));
  }
  return ids;
}

async function openCompetition(seats) {
  // The same seed questions as db-competition-attempt.test.js (4 + 5 at
  // Level 1), because the DB tests run side by side on one database and that
  // test answers 9 to whatever Level 1 question it gets.
  for (let level = 0; level <= 8; level += 1) {
    const [a, b] = level === 1 ? [4, 5] : [1, 2];
    await query(
      `INSERT INTO questions (level, type, numbers, answer)
       SELECT $1::smallint, 'add_sub', ARRAY[$2::numeric, $3::numeric], $4::numeric
        WHERE NOT EXISTS (SELECT 1 FROM questions WHERE level = $1::smallint)`,
      [level, a, b, a + b],
    );
  }
  const day = new Date(Date.now() + 3 * 864e5 + 5.5 * 3600e3).toISOString().slice(0, 10);
  const asOwner = (req) => req.set('Authorization', `Bearer ${ownerToken}`);
  const made = await asOwner(request(app).post('/api/owner/competitions')).send({
    name: `Seat Cup ${stamp}`,
    questionCount: 1,
    examDay: day,
    fromHour: 10,
    toHour: 12,
    timeLimitMinutes: 30,
    seats,
    feePerStudentPaise: 10000,
  });
  assert.equal(made.status, 201, JSON.stringify(made.body));
  const id = made.body.competition.id;
  assert.equal((await asOwner(request(app).post(`/api/owner/competitions/${id}/open`))).status, 200);
  return id;
}

const register = (academyId, competitionId, studentIds) =>
  request(app)
    .post(`/api/academy/competitions/${competitionId}/registrations`)
    .set('Authorization', `Bearer ${signToken({ sub: String(academyId), role: 'academy', academyId }, null)}`)
    .send({ registrations: studentIds.map((studentId) => ({ studentId, slot: 10 })) });

after(async () => pool?.end());

test('two academies registering at once share the seats, never more', { skip }, async () => {
  await setup();
  const A = await makeAcademy(1);
  const B = await makeAcademy(2);
  const C = await openCompetition(3);
  const [a, b] = await Promise.all([
    register(A, C, await makeStudents(A, 2)),
    register(B, C, await makeStudents(B, 2)),
  ]);

  const statuses = [a.status, b.status].sort();
  assert.deepEqual(statuses, [201, 409], JSON.stringify([a.body, b.body]));
  const refused = a.status === 409 ? a : b;
  assert.equal(refused.body.error.code, 'SEATS_FULL');
  assert.equal(refused.body.error.seatsLeft, 1);

  const { rows } = await query(`SELECT count(*)::int AS n FROM registrations WHERE competition_id = $1`, [C]);
  assert.equal(rows[0].n, 2, 'the refused academy saved nothing');
});
