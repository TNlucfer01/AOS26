// AOS26: a student sees every question of a finished test, and the right
// answers once it has ended for everyone (student app #12), on a REAL
// Postgres, called the way the app calls it (seam 1).
// Skipped unless AOS26_DB_TEST=1 (npm run test:db uses in-memory PGlite).

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';

const skip = process.env.AOS26_DB_TEST !== '1' && 'set AOS26_DB_TEST=1 and DATABASE_URL to run';
const stamp = (Date.now() % 1_000_000) + 131;

let app;
let query;
let pool;
let signToken;
let academyId;
let anu;
let ravi;

const one = async (sql, params) => Number((await query(sql, params)).rows[0].id);

/** A test on the Level 2 paper (three sums of 88) that Anu and Ravi both got. */
async function sendTest(name) {
  const assessmentId = await one(
    `INSERT INTO assessments (academy_id, public_code, name, levels, time_limit_minutes, question_counts, status,
                              sent_at, ends_at)
     VALUES ($1, $2, $3, '{2}', 10, '{"add_sub": 3}', 'sent', now() - interval '1 day', now() + interval '1 hour')
     RETURNING id`,
    [academyId, `TR${stamp}${name}`, name],
  );
  for (let position = 1; position <= 3; position += 1) {
    await query(
      `INSERT INTO assessment_questions (assessment_id, level, position, type, numbers, answer)
       VALUES ($1, 2, $2, 'add_sub', '{77,11}', 88)`,
      [assessmentId, position],
    );
  }
  const give = (studentId) =>
    one(
      `INSERT INTO attempts (assessment_id, student_id, academy_id, level, status)
       VALUES ($1, $2, $3, 2, 'assigned') RETURNING id`,
      [assessmentId, studentId, academyId],
    );
  return { assessmentId, anus: await give(anu), ravis: await give(ravi) };
}

before(async () => {
  if (skip) return;
  ({ query, pool } = await import('../config/db.js'));
  const { createApp } = await import('../app.js');
  ({ signToken } = await import('../middlewares/auth.js'));
  app = createApp();
  academyId = await one(
    `INSERT INTO academies (name, owner_name, phone, email, status, plan_ends_at)
     VALUES ('Sri Abacus Academy', 'Sri', $1, $2, 'active', now() + interval '30 days') RETURNING id`,
    [`3${String(stamp).padStart(9, '5')}`, `review${stamp}@test.local`],
  );
  const add = (name, roll) =>
    one(
      `INSERT INTO students (academy_id, name, level, roll_no, status) VALUES ($1, $2, 2, $3, 'active') RETURNING id`,
      [academyId, name, roll],
    );
  anu = await add('Anu Kumar', `TR${stamp}1`);
  ravi = await add('Ravi Kumar', `TR${stamp}2`);
});

after(async () => pool?.end());

const call = (method, studentId, path, body) =>
  request(app)
    [method](`/api/student/tests/${path}`)
    .set(
      'Authorization',
      `Bearer ${signToken({ sub: String(studentId), role: 'student', academyId, studentId }, null)}`,
    )
    .send(body);
const phoneKey = 'phone-1';
const start = async (studentId, id) =>
  (await call('post', studentId, `${id}/start`, { phoneKey })).body.questions.map((q) => q.id);
const save = (studentId, id, questionId, answer) =>
  call('put', studentId, `${id}/answers/${questionId}`, { phoneKey, answer });
const handIn = (studentId, id) => call('post', studentId, `${id}/hand-in`, { phoneKey });
const review = (studentId, id) => call('get', studentId, id);
const code = (res) => [res.status, res.body.error?.code];

/** Whether the reply holds the right answers, checked on its raw text too. */
async function answersOpen(id) {
  const { body, text } = await review(anu, id);
  assert.equal(text.includes('"rightAnswer"'), body.rightAnswers.open);
  return body.rightAnswers.open;
}

const end = (assessmentId) =>
  query(`UPDATE assessments SET ends_at = now() - interval '1 second' WHERE id = $1`, [assessmentId]);
/** As if Start was pressed [minutes] ago; the test takes 10. */
const startedAgo = (id, minutes) =>
  query(`UPDATE attempts SET started_at = now() - make_interval(mins => $2) WHERE id = $1`, [id, minutes]);

test('each question has the own answer and right, wrong or skipped', { skip }, async () => {
  const { anus: id } = await sendTest('Every question');
  const [q1, q2] = await start(anu, id);
  await save(anu, id, q1, 88);
  await save(anu, id, q2, 80);
  const { marks } = (await handIn(anu, id)).body;

  const { status, body } = await review(anu, id);
  assert.equal(status, 200, JSON.stringify(body));
  assert.deepEqual(body.marks, marks, 'the same marks as at hand-in');
  assert.ok(Date.now() - new Date(marks.takenAt) < 60_000);
  assert.deepEqual(body.questions, [
    { position: 1, type: 'add_sub', numbers: [77, 11], answerGiven: 88, result: 'right' },
    { position: 2, type: 'add_sub', numbers: [77, 11], answerGiven: 80, result: 'wrong' },
    { position: 3, type: 'add_sub', numbers: [77, 11], answerGiven: null, result: 'skipped' },
  ]);
});

test('right answers wait until the test ended and the last student is out', { skip }, async () => {
  const { assessmentId, anus: id, ravis } = await sendTest('The last one');
  await start(anu, id);
  await handIn(anu, id);
  const { ends_at: endsAt } = (await query(`SELECT ends_at FROM assessments WHERE id = $1`, [assessmentId]))
    .rows[0];
  assert.deepEqual((await review(anu, id)).body.rightAnswers, {
    open: false,
    expectedAt: new Date(endsAt).toISOString(),
  });

  // Ravi started just before the end and keeps his full minutes.
  await start(ravi, ravis);
  await end(assessmentId);
  const { rightAnswers } = (await review(anu, id)).body;
  assert.equal(rightAnswers.open, false);
  const wait = (new Date(rightAnswers.expectedAt) - Date.now()) / 60_000;
  assert.ok(wait > 19 && wait <= 20, `his 10 minutes and 10 for late answers, not ${wait}`);

  await handIn(ravi, ravis);
  const { body } = await review(anu, id);
  assert.deepEqual(body.rightAnswers, { open: true, expectedAt: null });
  assert.deepEqual(
    body.questions.map((q) => q.rightAnswer),
    [88, 88, 88],
  );
});

test('right answers wait for late answers, for 10 minutes', { skip }, async () => {
  const { assessmentId, anus: id, ravis } = await sendTest('Late ones');
  await start(anu, id);
  await handIn(anu, id);
  await start(ravi, ravis);
  await end(assessmentId);
  await startedAgo(ravis, 11);
  assert.equal(await answersOpen(id), false, 'the clock handed his in a minute ago');
  await query(`UPDATE attempts SET submitted_at = now() - interval '9 minutes' WHERE id = $1`, [ravis]);
  assert.equal(await answersOpen(id), false);
  await query(`UPDATE attempts SET submitted_at = now() - interval '10 minutes' WHERE id = $1`, [ravis]);
  assert.equal(await answersOpen(id), true);
});

test('a test nobody else started opens when it ends', { skip }, async () => {
  const { assessmentId, anus: id } = await sendTest('Only Anu');
  await start(anu, id);
  await handIn(anu, id);
  assert.equal(await answersOpen(id), false);
  await end(assessmentId);
  assert.equal(await answersOpen(id), true);
});

test('only the own test, and only after handing in', { skip }, async () => {
  const { anus: id } = await sendTest('Mine');
  assert.deepEqual(code(await review(anu, id)), [404, 'NOT_FOUND'], 'not started');
  await start(anu, id);
  assert.deepEqual(code(await review(anu, id)), [404, 'NOT_FOUND'], 'still inside');
  await handIn(anu, id);
  assert.equal((await review(anu, id)).status, 200);
  assert.deepEqual(code(await review(ravi, id)), [404, 'NOT_FOUND']);
});
