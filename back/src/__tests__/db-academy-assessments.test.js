// AOS26: Academy app assessments (app #16, #17) on a REAL Postgres with
// migrations 017 and 018: a draft saved and sent copies one paper per
// level, and two Sends at once can't spend the same credits.
// Skipped unless AOS26_DB_TEST=1.
//
// Run it against a throwaway local database, never the live one:
//   AOS26_DB_TEST=1 DATABASE_URL="postgres://postgres@localhost:5433/aos26dev?sslmode=disable" \
//   DATABASE_SSL=false node --test src/__tests__/db-academy-assessments.test.js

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
  const { memoryTransport, useTransports } = await import('../services/transport.js');
  useTransports({ email: memoryTransport(), whatsapp: memoryTransport() });
  sessionLookups.academy = async () => new Date('2026-01-01T00:00:00Z');
  app = createApp();
  // One question of each type the drafts use, only where the bank has none,
  // so other tests' bank counts barely move.
  for (const [level, type, numbers, answer] of [
    [2, 'add_sub', [1, 2], 3],
    [5, 'add_sub', [1, 2], 3],
    [5, 'multiply', [6, 2], 12],
    [5, 'divide', [6, 2], 3],
  ]) {
    await query(
      `INSERT INTO questions (level, type, numbers, answer)
       SELECT $1::smallint, $2::text, $3::numeric[], $4::numeric
        WHERE NOT EXISTS (SELECT 1 FROM questions WHERE level = $1::smallint AND type = $2::text)`,
      [level, type, numbers, answer],
    );
  }
}

async function makeAcademy(n, credits) {
  const { rows } = await query(
    `INSERT INTO academies (name, owner_name, phone, email, status, plan_ends_at, credits_total)
     VALUES ($1, 'Ravi', $2, $3, 'active', now() + interval '30 days', $4) RETURNING id`,
    [
      `Test Academy ${stamp}-${n}`,
      `5${String(stamp * 10 + n).padStart(9, '6')}`,
      `test${stamp}${n}@test.local`,
      credits,
    ],
  );
  return Number(rows[0].id);
}

// Counts every student made, so roll numbers stay unique when one academy
// gets students more than once.
let kids = 0;

async function makeStudents(academyId, levels) {
  const ids = [];
  for (const [i, level] of levels.entries()) {
    const { rows } = await query(
      `INSERT INTO students (academy_id, name, level, roll_no, status, email)
       VALUES ($1, $2, $3, $4, 'active', $5) RETURNING id`,
      [academyId, `Test kid ${i}`, level, `TST${stamp}-${kids}`, `kid${stamp}-${kids}@test.local`],
    );
    ids.push(Number(rows[0].id));
    kids += 1;
  }
  return ids;
}

function api(academyId) {
  const token = signToken({ sub: String(academyId), role: 'academy', academyId }, null);
  return {
    post: (path, body = {}) =>
      request(app).post(`/api/academy${path}`).set('Authorization', `Bearer ${token}`).send(body),
  };
}

const ends = () => new Date(Date.now() + 2 * 864e5).toISOString();

after(async () => pool?.end());

test('a draft is saved and sent: one paper per level, attempts made, credits held', { skip }, async () => {
  await setup();
  const A = await makeAcademy(1, 10);
  const ids = await makeStudents(A, [2, 2, 5]);
  const made = await api(A).post('/assessments', {
    name: 'DB weekly',
    endsAt: ends(),
    studentIds: ids,
    countsByLevel: { 2: { addSub: 1 }, 5: { addSub: 1, multiply: 1, divide: 1 } },
  });
  assert.equal(made.status, 201, JSON.stringify(made.body));
  const id = made.body.assessment.id;

  const sent = await api(A).post(`/assessments/${id}/send`);
  assert.equal(sent.status, 200, JSON.stringify(sent.body));
  const papers = await query(
    `SELECT level, count(*)::int AS n FROM assessment_questions WHERE assessment_id = $1 GROUP BY level ORDER BY level`,
    [id],
  );
  assert.deepEqual(
    papers.rows.map((r) => [r.level, r.n]),
    [
      [2, 1],
      [5, 3],
    ],
  );
  const attempts = await query(`SELECT count(*)::int AS n FROM attempts WHERE assessment_id = $1`, [id]);
  assert.equal(attempts.rows[0].n, 3);
  const t = await query(`SELECT status, credits_held FROM assessments WHERE id = $1`, [id]);
  assert.deepEqual([t.rows[0].status, t.rows[0].credits_held], ['sent', 3]);
});

test('two Sends at once share the credits, never more', { skip }, async () => {
  const A = await makeAcademy(2, 3);
  const draft = async (n) => {
    const kids = await makeStudents(A, [2, 2]);
    const r = await api(A).post('/assessments', {
      name: `Race ${n}`,
      endsAt: ends(),
      studentIds: kids,
      countsByLevel: { 2: { addSub: 1 } },
    });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    return r.body.assessment.id;
  };
  const [x, y] = [await draft(1), await draft(2)];
  const [a, b] = await Promise.all([
    api(A).post(`/assessments/${x}/send`),
    api(A).post(`/assessments/${y}/send`),
  ]);
  assert.deepEqual([a.status, b.status].sort(), [200, 409], JSON.stringify([a.body, b.body]));
  const refused = a.status === 409 ? a : b;
  assert.equal(refused.body.error.code, 'CREDITS_SHORT');
  assert.equal(refused.body.error.missing, 1);
  const held = await query(
    `SELECT coalesce(sum(credits_held), 0)::int AS n FROM assessments WHERE academy_id = $1`,
    [A],
  );
  assert.equal(held.rows[0].n, 2);
});
