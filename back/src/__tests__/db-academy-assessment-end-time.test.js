// AOS26: the assessment clock and Close early (app #19, AD-12) on a REAL
// Postgres: it closes at the end time, held credits of students who never
// started come back, and a student who started before the end keeps their
// full minutes, then is auto-submitted. The clock's time is passed in.
// Skipped unless AOS26_DB_TEST=1 (npm run test:db uses in-memory PGlite).

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';

const skip = process.env.AOS26_DB_TEST !== '1' && 'set AOS26_DB_TEST=1 and DATABASE_URL to run';
const stamp = (Date.now() % 1_000_000) + 7;

let app;
let query;
let pool;
let signToken;
let store;

async function setup() {
  ({ query, pool } = await import('../config/db.js'));
  const { createApp } = await import('../app.js');
  ({ signToken } = await import('../middlewares/auth.js'));
  ({ academyAssessmentStore: store } = await import('../models/academyAssessment.model.js'));
  const { sessionLookups } = await import('../services/session.service.js');
  const { memoryTransport, useTransports } = await import('../services/transport.js');
  useTransports({ email: memoryTransport(), whatsapp: memoryTransport() });
  sessionLookups.academy = async () => new Date('2026-01-01T00:00:00Z');
  app = createApp();
  await query(
    `INSERT INTO questions (level, type, numbers, answer)
     SELECT 2::smallint, 'add_sub', ARRAY[1, 2]::numeric[], 3
      WHERE NOT EXISTS (SELECT 1 FROM questions WHERE level = 2 AND type = 'add_sub')`,
  );
}

async function makeAcademy(n, credits) {
  const { rows } = await query(
    `INSERT INTO academies (name, owner_name, phone, email, status, plan_ends_at, credits_total)
     VALUES ($1, 'Ravi', $2, $3, 'active', now() + interval '30 days', $4) RETURNING id`,
    [
      `End Academy ${stamp}-${n}`,
      `4${String(stamp * 10 + n).padStart(9, '6')}`,
      `end${stamp}${n}@test.local`,
      credits,
    ],
  );
  return Number(rows[0].id);
}

let kids = 0;
async function makeStudents(academyId, count) {
  const ids = [];
  for (let i = 0; i < count; i += 1) {
    const { rows } = await query(
      `INSERT INTO students (academy_id, name, level, roll_no, status, email)
       VALUES ($1, $2, 2, $3, 'active', $4) RETURNING id`,
      [academyId, `End kid ${i}`, `END${stamp}-${kids}`, `endkid${stamp}-${kids}@test.local`],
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

/** A sent assessment for `count` Level 2 students, 10 minutes, ending at `endsAt`. */
async function sent(academyId, count, endsAt) {
  const ids = await makeStudents(academyId, count);
  const made = await api(academyId).post('/assessments', {
    name: 'End test',
    timeLimitMinutes: 10,
    endsAt: new Date(Date.now() + 864e5).toISOString(),
    studentIds: ids,
    countsByLevel: { 2: { addSub: 1 } },
  });
  assert.equal(made.status, 201, JSON.stringify(made.body));
  const id = made.body.assessment.id;
  const res = await api(academyId).post(`/assessments/${id}/send`);
  assert.equal(res.status, 200, JSON.stringify(res.body));
  await query(`UPDATE assessments SET ends_at = $2 WHERE id = $1`, [id, endsAt]);
  return { id, ids };
}

/** Student `studentId` starts at `startedAt`, and answers right if `right`. */
async function start(id, studentId, startedAt, right) {
  const at = (
    await query(
      `UPDATE attempts SET status = 'started', started_at = $3
        WHERE assessment_id = $1 AND student_id = $2 RETURNING id`,
      [id, studentId, startedAt],
    )
  ).rows[0];
  if (right != null) {
    await query(
      `INSERT INTO answers (attempt_id, assessment_question_id, answer_given, is_correct)
       SELECT $1, q.id, 3, $3 FROM assessment_questions q WHERE q.assessment_id = $2`,
      [at.id, id, right],
    );
  }
}

async function academy(id) {
  return (await query(`SELECT credits_total, credits_used FROM academies WHERE id = $1`, [id])).rows[0];
}

after(async () => pool?.end());

test(
  'the clock closes it at the end time, and those who never started get their credit back',
  { skip },
  async () => {
    await setup();
    const A = await makeAcademy(1, 10);
    const end = new Date('2027-01-18T14:30:00Z');
    const { id, ids } = await sent(A, 3, end);
    await query(
      `UPDATE attempts SET status = 'submitted', started_at = $3, submitted_at = $3, score = 1
      WHERE assessment_id = $1 AND student_id = $2`,
      [id, ids[0], new Date('2027-01-18T10:00:00Z')],
    );

    await store.tick(new Date(end.getTime() - 60_000));
    let t = (await query(`SELECT status, credits_held FROM assessments WHERE id = $1`, [id])).rows[0];
    assert.deepEqual([t.status, t.credits_held], ['sent', 3], 'still open a minute before the end');

    await store.tick(end);
    t = (await query(`SELECT status, credits_held, closed_at FROM assessments WHERE id = $1`, [id])).rows[0];
    assert.deepEqual([t.status, t.credits_held], ['closed', 0]);
    assert.equal(new Date(t.closed_at).toISOString(), end.toISOString());
    // One took it (used); two never started (back).
    assert.equal((await academy(A)).credits_used, 1);
    const history = await query(`SELECT change, reason FROM credit_history WHERE assessment_id = $1`, [id]);
    assert.deepEqual(
      history.rows.map((r) => [r.change, r.reason]),
      [[-1, 'assessment']],
    );

    await store.tick(new Date(end.getTime() + 3_600_000));
    assert.equal((await academy(A)).credits_used, 1, 'running the clock again changes nothing');
  },
);

test(
  'a student who started before the end keeps their full minutes, then is auto-submitted',
  { skip },
  async () => {
    const A = await makeAcademy(2, 10);
    const end = new Date('2027-01-18T14:30:00Z');
    const { id, ids } = await sent(A, 2, end);
    await start(id, ids[0], new Date('2027-01-18T14:25:00Z'), true); // 5 minutes before the end

    await store.tick(end);
    let at = (
      await query(`SELECT status FROM attempts WHERE assessment_id = $1 AND student_id = $2`, [id, ids[0]])
    ).rows[0];
    assert.equal(at.status, 'started', 'the end time does not cut them short');
    // The one who started uses their credit; the other gets it back.
    assert.equal((await academy(A)).credits_used, 1);

    await store.tick(new Date('2027-01-18T14:35:00Z'));
    at = (
      await query(
        `SELECT status, score, time_taken_seconds, submitted_at FROM attempts
        WHERE assessment_id = $1 AND student_id = $2`,
        [id, ids[0]],
      )
    ).rows[0];
    assert.deepEqual([at.status, at.score, at.time_taken_seconds], ['auto_submitted', 1, 600]);
    assert.equal(new Date(at.submitted_at).toISOString(), '2027-01-18T14:35:00.000Z');
  },
);

test(
  'Close early through the route gives back the credits of those who never started',
  { skip },
  async () => {
    const A = await makeAcademy(3, 10);
    const { id, ids } = await sent(A, 3, new Date(Date.now() + 864e5));
    await start(id, ids[0], new Date(), false);

    const res = await api(A).post(`/assessments/${id}/close`);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.body.creditsReturned, 2);
    assert.equal(res.body.assessment.status, 'closed');
    assert.equal((await academy(A)).credits_used, 1);

    const again = await api(A).post(`/assessments/${id}/close`);
    assert.equal(again.status, 409);
    assert.equal((await academy(A)).credits_used, 1);
  },
);

test("another academy's token can't close or move this academy's assessment", { skip }, async () => {
  const A = await makeAcademy(4, 10);
  const B = await makeAcademy(5, 10);
  const { id } = await sent(A, 1, new Date(Date.now() + 864e5));
  const endsAt = new Date(Date.now() + 2 * 864e5).toISOString();
  assert.equal((await api(B).post(`/assessments/${id}/close`)).status, 404);
  assert.equal((await api(B).post(`/assessments/${id}/end-time`, { endsAt })).status, 404);
  const t = (await query(`SELECT status, ends_at FROM assessments WHERE id = $1`, [id])).rows[0];
  assert.equal(t.status, 'sent');
  assert.notEqual(new Date(t.ends_at).toISOString(), endsAt);

  const moved = await api(A).post(`/assessments/${id}/end-time`, { endsAt });
  assert.equal(moved.status, 200, JSON.stringify(moved.body));
  assert.equal(new Date(moved.body.assessment.endsAt).toISOString(), endsAt);
});

test('one assessment that cannot be closed does not stop the others', { skip }, async (t) => {
  const A = await makeAcademy(6, 10);
  const end = new Date(Date.now() - 60_000);
  const bad = await sent(A, 1, end);
  const good = await sent(A, 1, end);
  const close = store.close;
  t.mock.method(console, 'error', () => {});
  t.mock.method(store, 'close', function (academyId, id, ...rest) {
    if (id === Number(bad.id)) throw new Error('broken');
    return close.call(this, academyId, id, ...rest);
  });
  await store.tick(new Date());
  const { rows } = await query(`SELECT status FROM assessments WHERE id = ANY($1) ORDER BY id`, [
    [bad.id, good.id],
  ]);
  assert.deepEqual(
    rows.map((r) => r.status),
    ['sent', 'closed'],
  );
});
