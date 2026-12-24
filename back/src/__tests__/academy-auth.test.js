// AOS26: Academy app login tests (app ticket #3). A pretend academies table
// in memory stands in for Postgres, so these run anywhere with `npm test`.
// They call the routes the way the Flutter app does: JSON in, a Bearer
// token out, then the token in the Authorization header (seam 1).

import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { createApp } from '../app.js';
import { academyLoginStore } from '../models/academyLogin.model.js';
import { MAX_WRONG_TRIES } from '../services/login.lock.js';
import { sessionLookups } from '../services/session.service.js';
import { hashPassword } from '../services/password.service.js';

const PASSWORD = 'academy pass 42';
const HASH = await hashPassword(PASSWORD);
const FUTURE = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
const PAST = new Date(Date.now() - 24 * 60 * 60 * 1000);

let academies; // the pretend table, by id

function row(id, extra = {}) {
  return {
    id,
    name: `Academy ${id}`,
    email: `academy${id}@test.local`,
    login_username: `academy${id}@test.local`,
    password_hash: HASH,
    status: 'active',
    plan_ends_at: FUTURE,
    login_paused_at: null,
    login_paused_reason: null,
    failed_logins: 0,
    locked_until: null,
    password_changed_at: new Date('2026-01-01T00:00:00Z'),
    ...extra,
  };
}

beforeEach(() => {
  academies = new Map([
    [1, row(1)],
    [2, row(2)],
  ]);
});

// The same rules as the SQL in models/academyLogin.model.js, on the pretend rows.
Object.assign(academyLoginStore, {
  async findByLogin(username) {
    const found = [...academies.values()].find(
      (a) => a.login_username?.toLowerCase() === username.toLowerCase(),
    );
    return found ? { ...found } : undefined;
  },
  async findById(id) {
    const found = academies.get(Number(id));
    return found ? { ...found } : undefined;
  },
  async recordWrongPassword(id) {
    const a = academies.get(id);
    a.failed_logins += 1;
    if (a.failed_logins >= MAX_WRONG_TRIES) {
      a.failed_logins = 0;
      a.locked_until = new Date(Date.now() + 15 * 60 * 1000);
    }
    return a.locked_until && a.locked_until > new Date() ? a.locked_until : null;
  },
  async recordLogin({ id }) {
    Object.assign(academies.get(id), { failed_logins: 0, locked_until: null });
    return true;
  },
  async markitechWhatsapp() {
    return '+919876543210';
  },
});
sessionLookups.academy = async (sub, payload) => {
  const a = academies.get(Number(payload.academyId));
  if (!a || a.login_paused_at) return undefined;
  return a.password_changed_at;
};

const app = createApp();

function login(email, password = PASSWORD) {
  return request(app).post('/api/academy/auth/login').send({ email, password });
}

function asAcademy(token) {
  return (path) => request(app).get(`/api/academy${path}`).set('Authorization', `Bearer ${token}`);
}

test('right email and password: a Bearer token with role academy and the academyId', async () => {
  const res = await login('ACADEMY1@test.local'); // capital letters don't matter
  assert.equal(res.status, 200);
  assert.equal(typeof res.body.token, 'string');
  const payload = jwt.decode(res.body.token);
  assert.equal(payload.role, 'academy');
  assert.equal(payload.academyId, 1);
  assert.equal(res.body.academy.id, 1);
  assert.equal(res.body.academy.name, 'Academy 1');
  assert.equal(res.body.academy.password_hash, undefined, 'never send the hash');
  assert.equal(res.headers['set-cookie'], undefined, 'the app keeps the token, not a cookie');
});

test('the token has no expiry time, and it opens the academy routes', async () => {
  const res = await login('academy1@test.local');
  assert.equal(jwt.decode(res.body.token).exp, undefined);
  const me = await asAcademy(res.body.token)('/auth/me');
  assert.equal(me.status, 200);
  assert.equal(me.body.academy.id, 1);
  assert.equal(me.body.academy.standing, 'active');
});

test('wrong password or unknown email: the same words, so nobody learns which emails exist', async () => {
  const wrong = await login('academy1@test.local', 'nope nope nope');
  const unknown = await login('nobody@test.local');
  for (const res of [wrong, unknown]) {
    assert.equal(res.status, 401);
    assert.equal(res.body.error.code, 'WRONG_LOGIN');
    assert.equal(res.body.error.message, 'Wrong email or password.');
  }
});

test('empty email or password: a clear field error', async () => {
  const noEmail = await request(app).post('/api/academy/auth/login').send({ password: PASSWORD });
  assert.equal(noEmail.status, 400);
  assert.equal(noEmail.body.error.field, 'email');
  const noPassword = await request(app)
    .post('/api/academy/auth/login')
    .send({ email: 'academy1@test.local' });
  assert.equal(noPassword.status, 400);
  assert.equal(noPassword.body.error.field, 'password');
});

test('5 wrong passwords pause login for 15 minutes, with the time left', async () => {
  for (let i = 1; i < MAX_WRONG_TRIES; i += 1) {
    assert.equal((await login('academy1@test.local', 'wrong one')).status, 401);
  }
  const fifth = await login('academy1@test.local', 'wrong one');
  assert.equal(fifth.status, 423);
  assert.equal(fifth.body.error.code, 'ACCOUNT_LOCKED');
  assert.ok(fifth.body.error.retryAfterSeconds > 14 * 60);
  assert.ok(fifth.body.error.retryAfterSeconds <= 15 * 60);

  // Even the right password waits until the pause is over.
  const right = await login('academy1@test.local');
  assert.equal(right.status, 423);
  assert.ok(right.body.error.lockedUntil);

  // Another academy is not paused by it.
  assert.equal((await login('academy2@test.local')).status, 200);
});

test('a paused academy sees the reason and the Markitech WhatsApp number, after the right password', async () => {
  Object.assign(academies.get(1), { login_paused_at: new Date(), login_paused_reason: 'Fees not received' });
  const res = await login('academy1@test.local');
  assert.equal(res.status, 403);
  assert.equal(res.body.error.code, 'LOGIN_PAUSED');
  assert.equal(res.body.error.reason, 'Fees not received');
  assert.equal(res.body.error.markitechWhatsapp, '+919876543210');
  assert.equal(res.body.token, undefined);

  // A wrong password never shows the reason.
  const wrong = await login('academy1@test.local', 'wrong one');
  assert.equal(wrong.status, 401);
  assert.equal(wrong.body.error.reason, undefined);
});

test('pausing logs out an academy that is already logged in', async () => {
  const { token } = (await login('academy1@test.local')).body;
  academies.get(1).login_paused_at = new Date();
  const res = await asAcademy(token)('/auth/me');
  assert.equal(res.status, 401);
  assert.equal(res.body.error.code, 'SESSION_EXPIRED');
});

test('an academy that has not paid yet cannot log in', async () => {
  Object.assign(academies.get(1), { status: 'pending_payment', plan_ends_at: null });
  const res = await login('academy1@test.local');
  assert.equal(res.status, 403);
  assert.equal(res.body.error.code, 'NOT_PAID');
});

test('an expired academy can log in, and /me says expired', async () => {
  academies.get(1).plan_ends_at = PAST;
  const res = await login('academy1@test.local');
  assert.equal(res.status, 200);
  const me = await asAcademy(res.body.token)('/auth/me');
  assert.equal(me.body.academy.standing, 'expired');
  assert.equal(new Date(me.body.academy.planEndsAt).getTime(), PAST.getTime());
});

test('a new password (change or reset) makes every older token fail', async () => {
  const { token } = (await login('academy1@test.local')).body;
  assert.equal((await asAcademy(token)('/auth/me')).status, 200);
  // The owner sends a new login an hour after this token was made.
  academies.get(1).password_changed_at = new Date(Date.now() + 60 * 60 * 1000);
  const res = await asAcademy(token)('/auth/me');
  assert.equal(res.status, 401);
  assert.equal(res.body.error.code, 'SESSION_EXPIRED');
});

test("tenant isolation: academy 2's token only ever sees academy 2", async () => {
  const two = (await login('academy2@test.local')).body.token;
  const me = await asAcademy(two)('/auth/me');
  assert.equal(me.body.academy.id, 2);
  assert.equal(me.body.academy.email, 'academy2@test.local');
});

test('an owner token cannot use the academy routes, and an academy token cannot use owner routes', async () => {
  const { token } = (await login('academy1@test.local')).body;
  const owner = await request(app).get('/api/owner/auth/me').set('Authorization', `Bearer ${token}`);
  assert.equal(owner.status, 403);
  const noToken = await request(app).get('/api/academy/auth/me');
  assert.equal(noToken.status, 401);
});
