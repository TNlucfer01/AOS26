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
const ACADEMY_PHONE = `5${String(stamp).padStart(9, '3')}`;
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
    [ACADEMY_PHONE, `studentlogin${stamp}@test.local`],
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
    academyPhone: ACADEMY_PHONE,
    academyWhatsapp: ACADEMY_PHONE, // it has no WhatsApp number of its own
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

test("the academy's own WhatsApp number, when it has one", { skip }, async () => {
  await query(`UPDATE academies SET whatsapp = '9000012345' WHERE id = $1`, [academyId]);
  const { student } = (await login(ANU)).body;
  assert.deepEqual([student.academyPhone, student.academyWhatsapp], [ACADEMY_PHONE, '9000012345']);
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

test('5 wrong passwords in a row stop login for 15 minutes', { skip }, async () => {
  for (let i = 1; i < 5; i += 1) assert.equal((await login(ANU, 'guess')).status, 401);
  // The right password still works on the 5th try, and clears the count.
  assert.equal((await login(ANU)).status, 200);
  for (let i = 1; i < 5; i += 1) assert.equal((await login(ANU, 'guess')).status, 401);

  for (const res of [await login(ANU, 'guess'), await login(ANU)]) {
    assert.equal(res.status, 423);
    assert.equal(res.body.error.code, 'ACCOUNT_LOCKED');
    assert.equal(res.body.error.message, 'Too many wrong tries. You can try again in 15 minutes.');
    assert.ok(res.body.error.retryAfterSeconds > 14 * 60);
  }
  assert.equal((await login(RAVI)).status, 200, 'another student is not locked');

  await query(`UPDATE students SET locked_until = now() - interval '1 second' WHERE id = $1`, [anuId]);
  assert.equal((await login(ANU)).status, 200);
});

test('a lock or a new login that comes during the password check wins', { skip }, async () => {
  const { studentLoginStore } = await import('../models/studentLogin.model.js');
  const before = await studentLoginStore.findByLogin(ANU);
  await query(`UPDATE students SET locked_until = now() + interval '9 minutes' WHERE id = $1`, [anuId]);
  assert.equal(await studentLoginStore.recordLogin(before), false);
  assert.equal(
    (await login(ANU)).body.error.message,
    'Too many wrong tries. You can try again in 9 minutes.',
  );
  await query(`UPDATE students SET locked_until = NULL WHERE id = $1`, [anuId]);
  assert.equal(await studentLoginStore.recordLogin({ ...before, password_hash: 'the old one' }), false);
  assert.equal(await studentLoginStore.recordLogin(before), true);
});

test('a new login ends the old one on every phone, and the lock', { skip }, async () => {
  const { makeLogin } = await import('../services/login.service.js');
  const { studentStore } = await import('../models/student.model.js');
  // A phone that logged in a minute ago (tokens keep whole seconds).
  const iat = Math.floor(Date.now() / 1000) - 60;
  const oldPhone = signToken({ sub: String(anuId), role: 'student', academyId, studentId: anuId, iat }, null);
  await query(
    `UPDATE students SET password_changed_at = now() - interval '1 hour',
            locked_until = now() + interval '9 minutes' WHERE id = $1`,
    [anuId],
  );
  assert.equal((await get('/auth/me', oldPhone)).status, 200);

  const fresh = await makeLogin(ANU);
  await studentStore.setLogin(anuId, fresh);
  const refused = await get('/auth/me', oldPhone);
  assert.deepEqual([refused.status, refused.body.error.code], [401, 'SESSION_EXPIRED']);
  assert.equal((await login(ANU)).body.error.code, 'WRONG_LOGIN');
  const again = await login(ANU, fresh.password);
  assert.equal((await get('/auth/me', again.body.token)).status, 200);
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
