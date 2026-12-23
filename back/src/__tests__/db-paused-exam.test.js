// AOS26: a paid exam while the academy's login is paused, or after its plan
// has ended (student app #25, SD-10), on a REAL Postgres, called the way the
// app calls it (seam 1). Tests and a pause are in db-student-access.test.js.
// Skipped unless AOS26_DB_TEST=1 (npm run test:db uses in-memory PGlite).

import { test, before, after, mock } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';

const skip = process.env.AOS26_DB_TEST !== '1' && 'set AOS26_DB_TEST=1 and DATABASE_URL to run';
const stamp = (Date.now() % 1_000_000) + 251;
const PASSWORD = 'family pass 42';
const ANU = `PE${stamp}1`;
const RAVI = `PE${stamp}2`;
const DAY = '2034-01-20';
const at = (hhmm, day = DAY) => new Date(`${day}T${hhmm}:00+05:30`);
const setClock = (...when) => mock.timers.setTime(at(...when).getTime());
const ONLY = "Your academy's login is paused. Today it opens only for your exam.";

let app;
let query;
let pool;
let academyId;
let exam;
let nextExam;

const one = async (sql, params) => Number((await query(sql, params)).rows[0].id);

before(async () => {
  if (skip) return;
  ({ query, pool } = await import('../config/db.js'));
  const { createApp } = await import('../app.js');
  const { hashPassword } = await import('../services/password.service.js');
  app = createApp();
  await query(`INSERT INTO questions (level, type, numbers, answer) VALUES (2, 'add_sub', '{4,5}', 9)`);
  academyId = await one(
    `INSERT INTO academies (name, owner_name, phone, email, status, plan_ends_at, login_paused_at)
     VALUES ('Sri Abacus Academy', 'Sri', $1, $2, 'active', $3, $3) RETURNING id`,
    [`2${String(stamp).padStart(9, '6')}`, `pausedexam${stamp}@test.local`, at('09:00', '2034-01-01')],
  );
  const hash = await hashPassword(PASSWORD);
  const addStudent = (name, rollNumber) =>
    one(
      `INSERT INTO students (academy_id, name, level, roll_no, login_username, password_hash, status)
       VALUES ($1, $2, 2, $3, $3, $4, 'active') RETURNING id`,
      [academyId, name, rollNumber, hash],
    );
  const anu = await addStudent('Anu', ANU);
  const ravi = await addStudent('Ravi', RAVI);
  const addExam = (name, day) =>
    one(
      `INSERT INTO competitions (public_code, name, exam_opens_at, exam_closes_at, time_limit_minutes, seats,
                                 question_count, status)
       VALUES ($1, $2, $3, $4, 30, 100, 1, 'registration_open') RETURNING id`,
      [`PE${stamp}${name}`, name, at('10:00', day), at('12:00', day)],
    );
  exam = await addExam('Today', DAY);
  nextExam = await addExam('Next', '2034-02-20');
  for (const [competition, student, paid] of [
    [exam, anu, true],
    [nextExam, anu, true],
    [exam, ravi, false],
  ]) {
    await query(
      `INSERT INTO registrations (competition_id, student_id, academy_id, level, slot, paid) VALUES ($1, $2, $3, 2, 10, $4)`,
      [competition, student, academyId, paid],
    );
  }
  mock.timers.enable({ apis: ['Date'], now: at('23:59', '2034-01-19') });
});

after(async () => {
  mock.timers.reset();
  await pool?.end();
});

const login = (rollNumber) =>
  request(app).post('/api/student/auth/login').send({ rollNumber, password: PASSWORD });
const refusal = (res) => [res.status, res.body.error?.code, res.body.error?.message];

test('a paid exam while the login is paused', { skip }, async () => {
  assert.equal(refusal(await login(ANU))[1], 'LOGIN_PAUSED', 'the day before');
  setClock('00:00');
  assert.equal(refusal(await login(RAVI))[1], 'LOGIN_PAUSED', 'not paid');
  const { token } = (await login(ANU)).body;
  assert.ok(token, 'the exam day starts at midnight in India');
  const call = (method, path, body) =>
    request(app)[method](`/api/student${path}`).set('Authorization', `Bearer ${token}`).send(body);

  // The app opens with these. The list of tests also says why the rest is shut.
  assert.equal((await call('get', '/auth/me')).status, 200);
  assert.equal((await call('get', '/tests')).body.limited, ONLY);
  const { competitions } = (await call('get', '/competitions')).body;
  assert.deepEqual(
    competitions.map((c) => c.id),
    [nextExam, exam],
    'the other paid exam is still there to see',
  );

  // Nothing else, and it says why.
  const phoneKey = 'phone-a';
  const only = [403, 'ONLY_RUNNING_TEST', ONLY];
  for (const path of ['/messages', '/tests/1', '/app-version', `/competitions/${nextExam}/result`]) {
    assert.deepEqual(refusal(await call('get', path)), only, path);
  }
  assert.deepEqual(refusal(await call('post', '/tests/1/start', { phoneKey })), only);
  // Other ways to write an id, which the route itself would understand.
  for (const path of ['/tests/%31/start', '/tests/0x1/start', '/tests/1.0/start']) {
    assert.deepEqual(refusal(await call('post', path, { phoneKey })), only, path);
  }
  assert.deepEqual(refusal(await call('post', `/competitions/${nextExam}/start`, { phoneKey })), only);

  // The whole exam, with the plan ended too.
  setClock('10:00');
  const paper = await call('post', `/competitions/${exam}/start`, { phoneKey });
  assert.equal(paper.status, 200, JSON.stringify(paper.body));
  const [{ id: paperId }] = paper.body.questions;
  const saved = await call('post', `/competitions/${exam}/answer`, { phoneKey, paperId, answerGiven: 9 });
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
  assert.equal((await call('post', `/competitions/${exam}/submit`, { phoneKey })).status, 200);

  setClock('00:00', '2034-01-21');
  assert.equal(refusal(await call('get', '/tests'))[1], 'LOGIN_PAUSED', 'the day after');

  await query(`UPDATE academies SET login_paused_at = NULL WHERE id = $1`, [academyId]);
  assert.equal((await call('get', '/tests')).body.limited, null);
});
