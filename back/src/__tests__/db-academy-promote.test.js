// AOS26: Promote tab (app #21) on a REAL Postgres: marks filters, a promote
// that saves a Promotion and its certificate, a Level 8 student who stops
// the whole promote, and another academy that can't reach these students.
// Skipped unless AOS26_DB_TEST=1.
//
// Run it against a throwaway local database, never the live one:
//   AOS26_DB_TEST=1 DATABASE_URL="postgres://postgres@localhost:5433/aos26dev?sslmode=disable" \
//   DATABASE_SSL=false node --test src/__tests__/db-academy-promote.test.js

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';

const skip = process.env.AOS26_DB_TEST !== '1' && 'set AOS26_DB_TEST=1 and DATABASE_URL to run';
const stamp = Date.now() % 1_000_000;

let app;
let query;
let pool;
let signToken;

async function setup() {
  ({ query, pool } = await import('../config/db.js'));
  const { createApp } = await import('../app.js');
  ({ signToken } = await import('../middlewares/auth.js'));
  const { sessionLookups } = await import('../services/session.service.js');
  sessionLookups.academy = async () => new Date('2026-01-01T00:00:00Z');
  app = createApp();
}

async function makeAcademy(n) {
  const { rows } = await query(
    `INSERT INTO academies (name, owner_name, phone, email, status, plan_ends_at)
     VALUES ($1, 'Ravi', $2, $3, 'active', now() + interval '30 days') RETURNING id`,
    [
      `Promote Academy ${stamp}-${n}`,
      `7${String(stamp * 10 + n).padStart(9, '3')}`,
      `promote${stamp}${n}@test.local`,
    ],
  );
  return Number(rows[0].id);
}

async function makeStudent(academyId, name, level) {
  const { rows } = await query(
    `INSERT INTO students (academy_id, name, level, roll_no, status)
     VALUES ($1, $2, $3, $4, 'active') RETURNING id`,
    [academyId, name, level, `PRM${stamp}${academyId}${name}`],
  );
  return Number(rows[0].id);
}

async function takeTest(academyId, name, marks) {
  const { rows } = await query(
    `INSERT INTO assessments (academy_id, public_code, name, levels, time_limit_minutes, question_counts, status, sent_at)
     VALUES ($1, $2, $3, '{2,8}', 10, '{"add_sub": 5}', 'sent', now()) RETURNING id`,
    [academyId, `PR${stamp}${academyId}${name}`, name],
  );
  const id = Number(rows[0].id);
  for (const [studentId, accuracy] of marks) {
    await query(
      `INSERT INTO attempts (assessment_id, student_id, academy_id, status, accuracy_percent, score)
       VALUES ($1, $2, $3, 'submitted', $4, 1)`,
      [id, studentId, academyId, accuracy],
    );
  }
  return id;
}

const as = (academyId) => `Bearer ${signToken({ sub: String(academyId), role: 'academy', academyId }, null)}`;

after(async () => pool?.end());

test('filters, promote with certificate, Level 8 refusal and tenant fence', { skip }, async () => {
  await setup();
  const A = await makeAcademy(1);
  const B = await makeAcademy(2);
  const asha = await makeStudent(A, 'Asha', 2);
  const bala = await makeStudent(A, 'Bala', 2);
  const top = await makeStudent(A, 'Top', 8);
  const week1 = await takeTest(A, 'Week 1', [
    [asha, 90],
    [bala, 40],
  ]);
  await takeTest(A, 'Week 2', [[asha, 70]]);

  const all = await request(app).get('/api/academy/promote').set('Authorization', as(A));
  assert.equal(all.status, 200, JSON.stringify(all.body));
  const ashaRow = all.body.data.find((s) => s.id === asha);
  assert.equal(ashaRow.averageAccuracy, 80);
  assert.equal(ashaRow.tests, 2);
  assert.equal(ashaRow.averageScore, null, 'no paper saved for these tests yet');

  // Week 1's Level 2 paper has 5 questions and Asha scored 4: avg 4/5 (A-13).
  // Week 2 has no paper saved, so it stays out of the out-of pair.
  for (let position = 1; position <= 5; position += 1) {
    await query(
      `INSERT INTO assessment_questions (assessment_id, level, position, type, numbers, answer)
       VALUES ($1, 2, $2, 'add_sub', '{1,2}', 3)`,
      [week1, position],
    );
  }
  await query(`UPDATE attempts SET score = 4 WHERE assessment_id = $1 AND student_id = $2`, [week1, asha]);
  const withPaper = await request(app).get('/api/academy/promote').set('Authorization', as(A));
  const ashaPaper = withPaper.body.data.find((s) => s.id === asha);
  assert.equal(ashaPaper.averageScore, 4);
  assert.equal(ashaPaper.averageOutOf, 5);
  assert.equal(ashaPaper.averageAccuracy, 80, 'the % is unchanged');
  assert.equal(all.body.data.find((s) => s.id === top).canPromote, false);
  assert.equal(all.body.tests.length, 2);

  const filtered = await request(app)
    .get(`/api/academy/promote?minAccuracy=50&assessmentIds=${week1}&level=2`)
    .set('Authorization', as(A));
  assert.deepEqual(
    filtered.body.data.map((s) => [s.id, s.averageAccuracy]),
    [[asha, 90]],
  );

  const refused = await request(app)
    .post('/api/academy/promote')
    .set('Authorization', as(A))
    .send({ studentIds: [asha, top], reason: 'Term 1' });
  assert.equal(refused.status, 409);
  assert.equal(refused.body.error.code, 'TOP_LEVEL');
  const none = await query(`SELECT count(*)::int AS n FROM promotions WHERE student_id = $1`, [asha]);
  assert.equal(none.rows[0].n, 0, 'nobody moved');

  const other = await request(app)
    .post('/api/academy/promote')
    .set('Authorization', as(B))
    .send({ studentIds: [asha], reason: 'Not mine' });
  assert.equal(other.status, 404);
  const theirs = await request(app).get('/api/academy/promote').set('Authorization', as(B));
  assert.deepEqual(theirs.body.data, []);

  const done = await request(app)
    .post('/api/academy/promote')
    .set('Authorization', as(A))
    .send({ studentIds: [asha, bala], reason: 'Term 1 results' });
  assert.equal(done.status, 200, JSON.stringify(done.body));
  assert.deepEqual(
    done.body.promoted.map((s) => [s.id, s.fromLevel, s.toLevel]),
    [
      [asha, 2, 3],
      [bala, 2, 3],
    ],
  );
  const { rows } = await query(
    `SELECT s.level, p.from_level, p.to_level, p.note, ce.id AS certificate_id
       FROM students s JOIN promotions p ON p.student_id = s.id
       JOIN certificates ce ON ce.promotion_id = p.id
      WHERE s.id = $1`,
    [asha],
  );
  assert.equal(rows.length, 1);
  assert.equal(Number(rows[0].level), 3);
  assert.equal(rows[0].note, 'Term 1 results');

  const page = await request(app).get(`/api/academy/students/${asha}`).set('Authorization', as(A));
  assert.equal(page.status, 200, JSON.stringify(page.body));
  assert.equal(page.body.certificates[0].title, 'Promoted to Level 3');
  assert.equal(page.body.certificates[0].levelName, 'Level 3');
});
