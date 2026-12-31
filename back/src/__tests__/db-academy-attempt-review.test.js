// AOS26: Attempt review (app #82, AD-22) on a REAL Postgres: one assessment
// attempt question by question, called the way the Academy app calls it.
// Nothing writes answers yet, so the test inserts answer rows directly.
// Skipped unless AOS26_DB_TEST=1 (npm run test:db uses in-memory PGlite).

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';

const skip = process.env.AOS26_DB_TEST !== '1' && 'set AOS26_DB_TEST=1 and DATABASE_URL to run';
const stamp = (Date.now() % 1_000_000) + 11;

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
  // Send copies 3 questions from the bank; the test then sets their sums.
  await query(
    `INSERT INTO questions (level, type, numbers, answer)
     SELECT 2::smallint, 'add_sub', ARRAY[1, 2]::numeric[], 3 FROM generate_series(1, 3)`,
  );
}

async function makeAcademy(n) {
  const { rows } = await query(
    `INSERT INTO academies (name, owner_name, phone, email, status, plan_ends_at, credits_total)
     VALUES ($1, 'Ravi', $2, $3, 'active', now() + interval '30 days', 50) RETURNING id`,
    [
      `Review Academy ${stamp}-${n}`,
      `5${String(stamp * 10 + n).padStart(9, '7')}`,
      `rev${stamp}${n}@test.local`,
    ],
  );
  return Number(rows[0].id);
}

async function makeStudent(academyId, name) {
  const { rows } = await query(
    `INSERT INTO students (academy_id, name, level, roll_no, status, email)
     VALUES ($1, $2, 2, $3, 'active', $4) RETURNING id`,
    [academyId, name, `REV${stamp}-${name}`, `rev${stamp}-${name.replace(/\W/g, '')}@test.local`],
  );
  return Number(rows[0].id);
}

const tokenFor = (academyId) => signToken({ sub: String(academyId), role: 'academy', academyId }, null);
const api = (academyId) => ({
  get: (path) =>
    request(app)
      .get(`/api/academy${path}`)
      .set('Authorization', `Bearer ${tokenFor(academyId)}`),
  post: (path, body = {}) =>
    request(app)
      .post(`/api/academy${path}`)
      .set('Authorization', `Bearer ${tokenFor(academyId)}`)
      .send(body),
});

/** A sent Level 2 assessment of 3 questions: 45 + 12 - 8, 34 x 7, 96 / 8. */
async function sentAssessment(academyId, studentIds) {
  const made = await api(academyId).post('/assessments', {
    name: 'Weekly 14',
    timeLimitMinutes: 10,
    endsAt: new Date(Date.now() + 864e5).toISOString(),
    studentIds,
    countsByLevel: { 2: { addSub: 3 } },
  });
  assert.equal(made.status, 201, JSON.stringify(made.body));
  const id = made.body.assessment.id;
  const sent = await api(academyId).post(`/assessments/${id}/send`);
  assert.equal(sent.status, 200, JSON.stringify(sent.body));
  const paper = [
    [1, 'add_sub', [45, 12, -8], 49],
    [2, 'multiply', [34, 7], 238],
    [3, 'divide', [96, 8], 12],
  ];
  for (const [position, type, numbers, answer] of paper) {
    await query(
      `UPDATE assessment_questions SET type = $3, numbers = $4::numeric[], answer = $5
        WHERE assessment_id = $1 AND position = $2`,
      [id, position, type, numbers, answer],
    );
  }
  return id;
}

/** Hands in one attempt with the given answers: [position, given, isCorrect, ms]. */
async function handIn(assessmentId, studentId, { score, accuracy, seconds, answers }) {
  const at = (
    await query(
      `UPDATE attempts SET status = 'submitted', started_at = now(), submitted_at = now(),
              score = $3, accuracy_percent = $4, time_taken_seconds = $5
        WHERE assessment_id = $1 AND student_id = $2 RETURNING id`,
      [assessmentId, studentId, score, accuracy, seconds],
    )
  ).rows[0];
  for (const [position, given, right, ms] of answers) {
    await query(
      `INSERT INTO answers (attempt_id, assessment_question_id, answer_given, is_correct, time_taken_ms)
       SELECT $1, q.id, $4, $5, $6 FROM assessment_questions q WHERE q.assessment_id = $2 AND q.position = $3`,
      [at.id, assessmentId, position, given, right, ms],
    );
  }
  return Number(at.id);
}

async function attemptIdOf(assessmentId, studentId) {
  const { rows } = await query(`SELECT id FROM attempts WHERE assessment_id = $1 AND student_id = $2`, [
    assessmentId,
    studentId,
  ]);
  return Number(rows[0].id);
}

after(async () => pool?.end());

let ready;
/** One shared world: academy A with a sent assessment, and academy B. */
async function world() {
  ready ??= (async () => {
    await setup();
    const A = await makeAcademy(1);
    const B = await makeAcademy(2);
    const asha = await makeStudent(A, 'Asha K.');
    const bala = await makeStudent(A, 'Bala');
    const cara = await makeStudent(A, 'Cara');
    const id = await sentAssessment(A, [asha, bala, cara]);
    // Asha: right, wrong, then an answer row with no answer (skipped).
    const ashaAttempt = await handIn(id, asha, {
      score: 1,
      accuracy: 50,
      seconds: 31,
      answers: [
        [1, 49, true, 6000],
        [2, 228, false, 21000],
        [3, null, null, 4000],
      ],
    });
    // Bala: two right, no answer row at all for question 3 (skipped).
    const balaAttempt = await handIn(id, bala, {
      score: 2,
      accuracy: 100,
      seconds: 40,
      answers: [
        [1, 49, true, 9000],
        [2, 238, true, 12000],
      ],
    });
    return { A, B, id, ashaAttempt, balaAttempt, caraAttempt: await attemptIdOf(id, cara) };
  })();
  return ready;
}

test('one attempt: summary, totals by type, and every question in order', { skip }, async () => {
  const w = await world();
  const res = await api(w.A).get(`/attempts/${w.ashaAttempt}`);
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.deepEqual(res.body.attempt, {
    id: w.ashaAttempt,
    assessmentId: w.id,
    assessmentName: 'Weekly 14',
    studentId: res.body.attempt.studentId,
    studentName: 'Asha K.',
    level: 2,
    levelName: 'Level 2',
    autoSubmitted: false,
    score: 1,
    outOf: 3,
    accuracyPercent: 50,
    timeTakenSeconds: 31,
    rank: 2,
    rankWords: 'Rank 2 in Level 2',
  });
  assert.deepEqual(res.body.byType, [
    { type: 'add_sub', typeWords: 'Add / subtract', right: 1, total: 1 },
    { type: 'multiply', typeWords: 'Multiply', right: 0, total: 1 },
    { type: 'divide', typeWords: 'Divide', right: 0, total: 1 },
  ]);
  assert.deepEqual(res.body.questions, [
    {
      position: 1,
      type: 'add_sub',
      numbers: [45, 12, -8],
      rightAnswer: 49,
      answerGiven: 49,
      result: 'right',
      timeTakenMs: 6000,
    },
    {
      position: 2,
      type: 'multiply',
      numbers: [34, 7],
      rightAnswer: 238,
      answerGiven: 228,
      result: 'wrong',
      timeTakenMs: 21000,
    },
    {
      position: 3,
      type: 'divide',
      numbers: [96, 8],
      rightAnswer: 12,
      answerGiven: null,
      result: 'skipped',
      timeTakenMs: 4000,
    },
  ]);
});

test('a question with no answer row is skipped, with no time', { skip }, async () => {
  const w = await world();
  const res = await api(w.A).get(`/attempts/${w.balaAttempt}`);
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.deepEqual(res.body.questions[2], {
    position: 3,
    type: 'divide',
    numbers: [96, 8],
    rightAnswer: 12,
    answerGiven: null,
    result: 'skipped',
    timeTakenMs: null,
  });
  assert.equal(res.body.attempt.rankWords, 'Rank 1 in Level 2');
});

test('the student page and the assessment results open it by attempt id', { skip }, async () => {
  const w = await world();
  const review = (await api(w.A).get(`/attempts/${w.ashaAttempt}`)).body;
  const page = await api(w.A).get(`/students/${review.attempt.studentId}`);
  assert.equal(page.status, 200, JSON.stringify(page.body));
  assert.deepEqual(
    page.body.results.map((r) => [r.name, r.attemptId]),
    [['Weekly 14', w.ashaAttempt]],
  );
  const results = await api(w.A).get(`/assessments/${w.id}/results`);
  assert.equal(results.status, 200, JSON.stringify(results.body));
  assert.deepEqual(
    results.body.levels[0].rows.map((r) => [r.name, r.attemptId]),
    [
      ['Bala', w.balaAttempt],
      ['Asha K.', w.ashaAttempt],
    ],
  );
});

test("an attempt not handed in yet can't be reviewed (the paper stays hidden, D-46)", { skip }, async () => {
  const w = await world();
  const res = await api(w.A).get(`/attempts/${w.caraAttempt}`);
  assert.equal(res.status, 404, JSON.stringify(res.body));
  assert.equal(res.body.error.code, 'NOT_FOUND');
});

test("another academy's token can't see this attempt", { skip }, async () => {
  const w = await world();
  const res = await api(w.B).get(`/attempts/${w.ashaAttempt}`);
  assert.equal(res.status, 404, JSON.stringify(res.body));
  assert.equal(res.body.error.code, 'NOT_FOUND');
  assert.equal(res.body.questions, undefined);
});

test(
  'the Owner sees the same answers, only at the right academy and assessment (D-98)',
  { skip },
  async () => {
    const w = await world();
    const { rows } = await query(
      `INSERT INTO owners (name, email, password_hash) VALUES ('Owner', $1, 'x') RETURNING id`,
      [`rev-owner${stamp}@test.local`],
    );
    const { sessionLookups } = await import('../services/session.service.js');
    sessionLookups.owner = async () => new Date('2026-01-01T00:00:00Z');
    const token = signToken({ sub: String(rows[0].id), role: 'owner' }, null);
    const open = (academyId, assessmentId, attemptId, bearer = token) =>
      request(app)
        .get(`/api/owner/academies/${academyId}/assessments/${assessmentId}/attempts/${attemptId}`)
        .set('Authorization', `Bearer ${bearer}`);

    const res = await open(w.A, w.id, w.ashaAttempt);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.deepEqual(res.body, (await api(w.A).get(`/attempts/${w.ashaAttempt}`)).body);

    assert.equal((await open(w.B, w.id, w.ashaAttempt)).status, 404, 'another academy');
    assert.equal((await open(w.A, w.id + 1, w.ashaAttempt)).status, 404, 'another assessment');
    assert.equal((await open(w.A, w.id, w.caraAttempt)).status, 404, 'not handed in yet');
    assert.equal((await open(w.A, w.id, 'abc')).status, 404);
    const academy = await open(w.A, w.id, w.ashaAttempt, tokenFor(w.A));
    assert.ok([401, 403].includes(academy.status), "an academy's login can't use the Owner's address");
  },
);

test('a bad or unknown attempt id is a 404', { skip }, async () => {
  const w = await world();
  assert.equal((await api(w.A).get('/attempts/abc')).status, 404);
  assert.equal((await api(w.A).get('/attempts/999999999')).status, 404);
});
