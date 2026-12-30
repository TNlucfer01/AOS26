// AOS26: what a Student login may do while its academy's login is paused, or
// after its plan has ended (student app #13), on a REAL Postgres, called the
// way the app calls it (seam 1).
// Skipped unless AOS26_DB_TEST=1 (npm run test:db uses in-memory PGlite).

import { test, before, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';

const skip = process.env.AOS26_DB_TEST !== '1' && 'set AOS26_DB_TEST=1 and DATABASE_URL to run';
const stamp = (Date.now() % 1_000_000) + 171;
const PASSWORD = 'family pass 42';
const ANU = `SA${stamp}1`;
const PAUSED = "Your academy's login is stopped for now. Please contact your academy.";

let app;
let query;
let pool;
let academyId;
let anu;
let token;

const one = async (sql, params) => Number((await query(sql, params)).rows[0].id);

/** Anu's Attempt in a sent test with two sums. */
async function giveTest(name) {
  const id = await one(
    `INSERT INTO assessments (academy_id, public_code, name, levels, time_limit_minutes, question_counts, status,
                              sent_at, ends_at)
     VALUES ($1, $2, $3, '{2}', 10, '{"add_sub": 2}', 'sent', now() - interval '1 day', now() + interval '1 hour')
     RETURNING id`,
    [academyId, `SA${stamp}${name}`, name],
  );
  for (const position of [1, 2]) {
    await query(
      `INSERT INTO assessment_questions (assessment_id, level, position, type, numbers, answer)
       VALUES ($1, 2, $2, 'add_sub', '{77,11}', 88)`,
      [id, position],
    );
  }
  return one(
    `INSERT INTO attempts (assessment_id, student_id, academy_id, level, status)
     VALUES ($1, $2, $3, 2, 'assigned') RETURNING id`,
    [id, anu, academyId],
  );
}

before(async () => {
  if (skip) return;
  ({ query, pool } = await import('../config/db.js'));
  const { createApp } = await import('../app.js');
  const { hashPassword } = await import('../services/password.service.js');
  app = createApp();
  academyId = await one(
    `INSERT INTO academies (name, owner_name, phone, email, status, plan_ends_at)
     VALUES ('Sri Abacus Academy', 'Sri', $1, $2, 'active', now() + interval '30 days') RETURNING id`,
    [`3${String(stamp).padStart(9, '6')}`, `access${stamp}@test.local`],
  );
  anu = await one(
    `INSERT INTO students (academy_id, name, level, roll_no, login_username, password_hash, status)
     VALUES ($1, 'Anu Kumar', 2, $2, $2, $3, 'active') RETURNING id`,
    [academyId, ANU, await hashPassword(PASSWORD)],
  );
  token = (await login()).body.token;
});

after(async () => pool?.end());
afterEach(async () => {
  if (!skip) await query(`UPDATE academies SET login_paused_at = NULL WHERE id = $1`, [academyId]);
});

const pause = () => query(`UPDATE academies SET login_paused_at = now() WHERE id = $1`, [academyId]);
const login = (password = PASSWORD) =>
  request(app).post('/api/student/auth/login').send({ rollNumber: ANU, password });
const call = (method, path, body) =>
  request(app)[method](`/api/student${path}`).set('Authorization', `Bearer ${token}`).send(body);
const phoneKey = 'phone-1';
const start = (id) => call('post', `/tests/${id}/start`, { phoneKey });
const answer = (id, questionId, more) =>
  call('put', `/tests/${id}/answers/${questionId}`, { phoneKey, answer: 88, ...more });
const handIn = (id, more) => call('post', `/tests/${id}/hand-in`, { phoneKey, ...more });
const refusal = (res) => [res.status, res.body.error?.code, res.body.error?.message];

test('Login paused stops the login and phones already logged in, with the same words', { skip }, async () => {
  const id = await giveTest('Not started');
  await pause();
  const stopped = [403, 'LOGIN_PAUSED', PAUSED];
  assert.deepEqual(refusal(await login()), stopped);
  for (const path of ['/auth/me', '/tests', `/tests/${id}`, '/competitions']) {
    assert.deepEqual(refusal(await call('get', path)), stopped, path);
  }
  assert.deepEqual(refusal(await start(id)), stopped);
  // Only after the right password, so a stranger learns nothing.
  assert.equal((await login('guess')).body.error.code, 'WRONG_LOGIN');

  await query(`UPDATE academies SET login_paused_at = NULL WHERE id = $1`, [academyId]);
  assert.equal((await call('get', '/tests')).status, 200, 'the same login works again after the pause');
});

test('a student inside a test when the pause starts can finish it, and nothing else', { skip }, async () => {
  const id = await giveTest('Inside');
  const other = await giveTest('Another');
  const [q1] = (await start(id)).body.questions.map((q) => q.id);
  await pause();

  assert.equal(refusal(await login())[1], 'LOGIN_PAUSED', 'no new login');
  // The app asks these when it is opened again in the middle.
  assert.equal((await call('get', '/auth/me')).status, 200);
  assert.equal((await call('get', '/tests')).status, 200);
  assert.equal((await start(id)).status, 200);

  // Its own code, so the app doesn't end the login in the middle of the test.
  const only = [
    403,
    'ONLY_RUNNING_TEST',
    "Your academy's login is stopped for now. You can only finish the test you started.",
  ];
  assert.deepEqual(refusal(await start(other)), only);
  assert.deepEqual(refusal(await call('get', '/competitions')), only);

  assert.equal((await answer(id, q1)).status, 200);
  assert.equal((await handIn(id)).body.marks.score, 1);
  // Until the test's time and the 10 minutes for Late answers are over.
  assert.equal((await call('get', `/tests/${id}`)).status, 200);
  await query(`UPDATE attempts SET started_at = now() - interval '20 minutes' WHERE id = $1`, [id]);
  assert.equal(refusal(await call('get', `/tests/${id}`))[1], 'LOGIN_PAUSED');
});

test('Late answers still arrive after the clock handed the test in', { skip }, async () => {
  const id = await giveTest('Late');
  const [q1] = (await start(id)).body.questions.map((q) => q.id);
  await pause();
  await query(`UPDATE attempts SET started_at = now() - interval '15 minutes' WHERE id = $1`, [id]);
  assert.equal((await answer(id, q1, { secondsLeft: 60 })).status, 200);
  assert.equal((await handIn(id)).body.marks.score, 1);
});

test('a hand-in that waited for the internet still shows its marks', { skip }, async () => {
  const id = await giveTest('Waited');
  await start(id);
  await pause();
  // Pressed with 9 of 10 minutes left; the phone was offline for 14 minutes.
  await query(`UPDATE attempts SET started_at = now() - interval '15 minutes' WHERE id = $1`, [id]);
  assert.equal((await handIn(id, { secondsLeft: 540 })).status, 200);
  assert.equal((await call('get', '/tests')).status, 200);
  assert.equal((await call('get', `/tests/${id}`)).status, 200);
});

test('Archived keeps its own words, paused or not', { skip }, async () => {
  await query(`UPDATE students SET status = 'archived', archived_at = now() WHERE id = $1`, [anu]);
  await pause();
  for (const res of [await login(), await call('get', '/tests')]) {
    assert.deepEqual(refusal(res), [
      403,
      'STUDENT_ARCHIVED',
      'Your academy has closed this login. Please contact your academy.',
    ]);
  }
  await query(`UPDATE students SET status = 'active', archived_at = NULL WHERE id = $1`, [anu]);
});

test('waiting for approval: no login, and phones already logged in stop', { skip }, async () => {
  await query(`UPDATE students SET status = 'waiting_approval' WHERE id = $1`, [anu]);
  try {
    for (const res of [await login(), await call('get', '/tests'), await call('get', '/auth/me')]) {
      assert.deepEqual(refusal(res), [
        403,
        'NOT_APPROVED',
        'Your academy has not approved this login yet. Please contact your academy.',
      ]);
    }
    assert.equal((await login('guess')).body.error.code, 'WRONG_LOGIN');
  } finally {
    await query(`UPDATE students SET status = 'active' WHERE id = $1`, [anu]);
  }
  assert.equal((await login()).status, 200, 'approved: the login works');
});

test('after the plan ends: log in, take a test already sent, see old marks', { skip }, async () => {
  const id = await giveTest('Plan ended');
  await query(`UPDATE academies SET plan_ends_at = now() - interval '1 day' WHERE id = $1`, [academyId]);
  assert.equal((await login()).status, 200);
  const { questions } = (await start(id)).body;
  assert.equal((await answer(id, questions[0].id)).status, 200);
  assert.equal((await handIn(id)).body.marks.score, 1);
  assert.equal((await call('get', `/tests/${id}`)).status, 200);
  const { finished } = (await call('get', '/tests')).body;
  assert.ok(finished.some((t) => t.id === id && t.score === 1));
});
