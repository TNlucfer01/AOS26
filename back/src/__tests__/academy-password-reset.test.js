// AOS26: Academy app forgot password (app ticket #4). A pretend academies
// table in memory stands in for Postgres. The routes are called the way the
// Flutter app and the reset page do (seam 1).

import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { createApp } from '../app.js';
import { config } from '../config/env.js';
import { academyLoginStore } from '../models/academyLogin.model.js';
import { sessionLookups } from '../services/session.service.js';
import { checkPassword, hashPassword } from '../services/password.service.js';
import { mailer } from '../services/mail.service.js';
import { memoryTransport, useTransports } from '../services/transport.js';

const PASSWORD = 'academy pass 42';
const NEW_PASSWORD = 'a brand new pass 7';
const HASH = await hashPassword(PASSWORD);
const PASSWORD_2 = 'second academy pass';
const HASH_2 = await hashPassword(PASSWORD_2);
const FUTURE = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);

let academies; // the pretend table, by id
let sentMail;

function row(id, extra = {}) {
  return {
    id,
    name: `Academy ${id}`,
    email: `office${id}@test.local`,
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
    [2, row(2, { password_hash: HASH_2 })],
    [3, row(3, { password_hash: null, login_username: 'nologin@test.local' })],
  ]);
  sentMail = [];
});

mailer.send = async (message) => sentMail.push(message);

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
  async recordWrongPassword() {
    return null;
  },
  async recordLogin() {
    return true;
  },
  async markitechWhatsapp() {
    return null;
  },
  async setPassword({ id }, passwordHash) {
    // Whole seconds later than any token made before, like now() in SQL.
    const changedAt = new Date(Math.ceil(Date.now() / 1000) * 1000 + 1000);
    Object.assign(academies.get(id), {
      password_hash: passwordHash,
      password_changed_at: changedAt,
      failed_logins: 0,
      locked_until: null,
    });
    return changedAt;
  },
});
sessionLookups.academy = async (sub, payload) =>
  academies.get(Number(payload.academyId))?.password_changed_at;

const app = createApp();

const forgot = (email) => request(app).post('/api/academy/auth/forgot-password').send({ email });
const reset = (token, password = NEW_PASSWORD) =>
  request(app).post('/api/academy/auth/reset-password').send({ token, password });
const login = (email, password) => request(app).post('/api/academy/auth/login').send({ email, password });

/** Asks for a link for academy [id] and returns the token inside it. */
async function resetToken(id = 1) {
  await forgot(`academy${id}@test.local`);
  const link = sentMail.at(-1).text.match(/\/academy\/reset-password\?token=(\S+)/);
  return decodeURIComponent(link[1]);
}

test('forgot password: the same answer for any email, and a link only to the academy', async () => {
  const unknown = await forgot('nobody@test.local');
  const known = await forgot('ACADEMY1@test.local');
  for (const res of [unknown, known]) {
    assert.equal(res.status, 200);
    assert.deepEqual(res.body, { ok: true });
  }
  assert.equal(sentMail.length, 1);
  assert.equal(sentMail[0].to, 'academy1@test.local', 'sent to the login email');
  assert.match(sentMail[0].text, new RegExp(`^.*${config.appUrl}/academy/reset-password\\?token=`, 'm'));
});

test('forgot password: an empty email is a field error; no link for an academy without a login', async () => {
  const empty = await forgot('');
  assert.equal(empty.status, 400);
  assert.equal(empty.body.error.field, 'email');

  const noLogin = await forgot('nologin@test.local');
  assert.equal(noLogin.status, 200);
  assert.equal(sentMail.length, 0);
});

test('the link expires after 15 minutes', async () => {
  const token = await resetToken();
  const { exp, iat } = jwt.decode(token);
  assert.equal(exp - iat, 15 * 60);
});

test('the link sets a new password once, and older app sessions end', async () => {
  const before = await login('academy1@test.local', PASSWORD);
  assert.equal(before.status, 200);

  const token = await resetToken();
  const res = await reset(token);
  assert.equal(res.status, 200);
  assert.ok(await checkPassword(NEW_PASSWORD, academies.get(1).password_hash));

  const again = await reset(token, 'yet another pass 9');
  assert.equal(again.status, 400);
  assert.equal(again.body.error.code, 'RESET_LINK_EXPIRED', 'the link works once');

  const oldSession = await request(app)
    .get('/api/academy/auth/me')
    .set('Authorization', `Bearer ${before.body.token}`);
  assert.equal(oldSession.status, 401, 'the old token no longer works');

  assert.equal((await login('academy1@test.local', NEW_PASSWORD)).status, 200);
});

test('a made-up link, an owner link or a short password is refused', async () => {
  assert.equal((await reset('not a token')).body.error.code, 'RESET_LINK_EXPIRED');

  const ownerLike = jwt.sign({ sub: '1', purpose: 'owner_password_reset' }, config.jwtSecret);
  assert.equal((await reset(ownerLike)).body.error.code, 'RESET_LINK_EXPIRED');

  const short = await reset(await resetToken(), 'short');
  assert.equal(short.status, 400);
  assert.equal(short.body.error.code, 'WEAK_PASSWORD');
  assert.ok(await checkPassword(PASSWORD, academies.get(1).password_hash), 'nothing changed');
});

test("tenant isolation: academy 1's link can't set academy 2's password", async () => {
  const token = await resetToken(1);
  // Swap the academy in the link without the secret: the signature breaks.
  const [header, payload, signature] = token.split('.');
  const claims = JSON.parse(Buffer.from(payload, 'base64url').toString());
  const swapped = Buffer.from(JSON.stringify({ ...claims, sub: '2' })).toString('base64url');
  const forged = `${header}.${swapped}.${signature}`;
  assert.equal((await reset(forged)).body.error.code, 'RESET_LINK_EXPIRED');

  assert.equal((await reset(token)).status, 200);
  assert.ok(
    await checkPassword(PASSWORD_2, academies.get(2).password_hash),
    "academy 2's password is untouched",
  );
});

// Review of 31 Dec 2026, card 15.
test('a refused email gives the same answer as an email nobody has', async () => {
  const { send } = mailer;
  mailer.send = async () => {
    throw new Error('Resend refused the email (HTTP 403)');
  };
  const [known, unknown] = [await forgot('academy1@test.local'), await forgot('nobody@test.local')];
  mailer.send = send;
  assert.deepEqual([known.status, known.body], [unknown.status, unknown.body]);
  assert.equal(known.status, 200);
});

test('without an email provider nobody is told that a link was sent', async () => {
  const undo = useTransports({ email: memoryTransport({ ready: false }) });
  config.isProduction = true;
  try {
    for (const email of ['academy1@test.local', 'nobody@test.local']) {
      const res = await forgot(email);
      assert.equal(res.status, 503);
      assert.equal(res.body.error.code, 'EMAIL_NOT_READY');
      assert.match(res.body.error.message, /no link was sent\. Contact Markitech/);
    }
  } finally {
    config.isProduction = false;
    undo();
  }
});

test('one login gets a few links, not hundreds', async () => {
  academies.set(77, row(77));
  for (let i = 0; i < 20; i += 1) assert.equal((await forgot('academy77@test.local')).status, 200);
  assert.equal(sentMail.length, 5);
});
