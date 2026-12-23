// AOS26: Student app login (student app #3) on a REAL Postgres, called the way
// the app calls it: JSON in, a Bearer token out, then the token in the
// Authorization header (seam 1).
// Skipped unless AOS26_DB_TEST=1 (npm run test:db uses in-memory PGlite).

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import jwt from 'jsonwebtoken';

const skip = process.env.AOS26_DB_TEST !== '1' && 'set AOS26_DB_TEST=1 and DATABASE_URL to run';
const stamp = (Date.now() % 1_000_000) + 29;
const PASSWORD = 'family pass 42';
const ANU = `SL${stamp}1`;
const RAVI = `SL${stamp}2`;

let app;
let query;
let pool;
let signToken;
let academyId;
let anuId;
let raviId;

before(async () => {
  if (skip) return;
  ({ query, pool } = await import('../config/db.js'));
  const { createApp } = await import('../app.js');
  ({ signToken } = await import('../middlewares/auth.js'));
  const { hashPassword } = await import('../services/password.service.js');
  const { sessionLookups } = await import('../services/session.service.js');
  sessionLookups.owner = async () => new Date('2026-01-01T00:00:00Z');
  app = createApp();

  const academy = await query(
    `INSERT INTO academies (name, owner_name, phone, email, status, plan_ends_at)
     VALUES ('Sri Abacus Academy', 'Sri', $1, $2, 'active', now() + interval '30 days') RETURNING id`,
    [`5${String(stamp).padStart(9, '3')}`, `studentlogin${stamp}@test.local`],
  );
  academyId = Number(academy.rows[0].id);
  const hash = await hashPassword(PASSWORD);
  const add = async (name, level, roll) => {
    const { rows } = await query(
      `INSERT INTO students (academy_id, name, level, roll_no, login_username, password_hash, status)
       VALUES ($1, $2, $3, $4, $4, $5, 'active') RETURNING id`,
      [academyId, name, level, roll, hash],
    );
    return Number(rows[0].id);
  };
  anuId = await add('Anu Kumar', 2, ANU);
  raviId = await add('Ravi Kumar', 0, RAVI);
});

after(async () => pool?.end());

const login = (rollNumber, password = PASSWORD) =>
  request(app).post('/api/student/auth/login').send({ rollNumber, password });
const get = (path, token) => request(app).get(`/api/student${path}`).set('Authorization', `Bearer ${token}`);

test('right roll number and password: a token with no end date that opens /me', { skip }, async () => {
  const res = await login(` ${ANU.toLowerCase()} `); // capitals and spaces don't matter
  assert.equal(res.status, 200, JSON.stringify(res.body));
  const student = {
    id: anuId,
    name: 'Anu Kumar',
    rollNumber: ANU,
    level: 2,
    levelName: 'Level 2',
    academyName: 'Sri Abacus Academy',
  };
  assert.deepEqual(res.body.student, student); // nothing more, so never the hash
  const { exp, role, studentId } = jwt.decode(res.body.token);
  assert.deepEqual({ exp, role, studentId }, { exp: undefined, role: 'student', studentId: anuId });
  assert.deepEqual((await get('/auth/me', res.body.token)).body.student, student);
});

test('a wrong roll number and a wrong password get the same answer', { skip }, async () => {
  const wrongPassword = await login(ANU, 'not the password');
  const wrongRoll = await login('SL-nobody');
  assert.equal(wrongPassword.status, 401);
  assert.equal(wrongPassword.body.error.code, 'WRONG_LOGIN');
  assert.equal(wrongRoll.status, 401);
  assert.deepEqual(wrongRoll.body, wrongPassword.body);
});

test('an empty roll number or password names the field', { skip }, async () => {
  const noRoll = await login('  ');
  assert.deepEqual([noRoll.status, noRoll.body.error.field], [400, 'rollNumber']);
  const noPassword = await login(ANU, '');
  assert.deepEqual([noPassword.status, noPassword.body.error.field], [400, 'password']);
});

test('the same login works on two phones at once', { skip }, async () => {
  const first = (await login(ANU)).body.token;
  const second = (await login(ANU)).body.token;
  assert.equal((await get('/auth/me', first)).status, 200);
  assert.equal((await get('/auth/me', second)).status, 200);
});

test('the student comes from the token, never the address or the body', { skip }, async () => {
  const { token } = (await login(ANU)).body;
  const res = await get(`/auth/me?studentId=${raviId}`, token).send({ studentId: raviId });
  assert.equal(res.body.student.id, anuId);
});

test('an owner or academy token is refused on student routes, and no token too', { skip }, async () => {
  const owner = signToken({ sub: 'owner', role: 'owner' });
  const academy = signToken({ sub: String(academyId), role: 'academy', academyId }, null);
  for (const path of ['/auth/me', '/competitions']) {
    assert.equal((await get(path, owner)).status, 403);
    assert.equal((await get(path, academy)).status, 403);
    assert.equal((await request(app).get(`/api/student${path}`)).status, 401);
  }
});

test('an Archived student is told so at login and on a logged-in phone', { skip }, async () => {
  const { token } = (await login(RAVI)).body;
  await query(`UPDATE students SET status = 'archived', archived_at = now() WHERE id = $1`, [raviId]);
  for (const res of [await login(RAVI), await get('/auth/me', token)]) {
    assert.equal(res.status, 403);
    assert.equal(res.body.error.code, 'STUDENT_ARCHIVED');
    assert.equal(
      res.body.error.message,
      'Your academy has archived this login. Please contact your academy.',
    );
  }
  // Only after the right password, so a stranger never learns the roll number exists.
  assert.equal((await login(RAVI, 'not the password')).body.error.code, 'WRONG_LOGIN');
});
