// AOS26: Academy app Profile and change password (app ticket #5). A pretend
// academies table in memory stands in for Postgres. The routes are called
// the way the Flutter app does: a Bearer token in the header (seam 1).

import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { createApp } from '../app.js';
import { academyLoginStore } from '../models/academyLogin.model.js';
import { sessionLookups } from '../services/session.service.js';
import { checkPassword, hashPassword } from '../services/password.service.js';

const PASSWORD = 'academy pass 42';
const NEW_PASSWORD = 'a brand new pass 7';
const HASH = await hashPassword(PASSWORD);
const FUTURE = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);

let academies; // the pretend table, by id

function row(id, extra = {}) {
  return {
    id,
    name: `Academy ${id}`,
    owner_name: `Owner ${id}`,
    phone: `98765000${id}0`,
    whatsapp: null,
    email: `office${id}@test.local`,
    address: `${id} Main Road, Chennai`,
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
    [2, row(2, { whatsapp: '9123456780', logo_url: 'data:image/png;base64,iVBORw0KGgo=' })],
  ]);
});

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
  async findProfile(id) {
    return this.findById(id);
  },
  async findLogo(id) {
    return this.findById(id);
  },
  async recordWrongPassword() {
    return null;
  },
  async recordLogin() {
    return true;
  },
  async markitechWhatsapp() {
    return '+919876543210';
  },
  async setPassword({ id }, passwordHash) {
    // Whole seconds later than any token made before, like now() in SQL.
    const changedAt = new Date(Math.ceil(Date.now() / 1000) * 1000 + 1000);
    Object.assign(academies.get(id), { password_hash: passwordHash, password_changed_at: changedAt });
    return changedAt;
  },
});
sessionLookups.academy = async (sub, payload) =>
  academies.get(Number(payload.academyId))?.password_changed_at;

const app = createApp();

async function tokenFor(id) {
  const res = await request(app)
    .post('/api/academy/auth/login')
    .send({ email: `academy${id}@test.local`, password: PASSWORD });
  assert.equal(res.status, 200);
  return res.body.token;
}

const as = (token) => ({
  get: (path) => request(app).get(`/api/academy${path}`).set('Authorization', `Bearer ${token}`),
  post: (path, body) =>
    request(app).post(`/api/academy${path}`).set('Authorization', `Bearer ${token}`).send(body),
});

test("profile shows the academy's details and the Markitech WhatsApp for Help", async () => {
  const res = await as(await tokenFor(1)).get('/profile');
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.profile, {
    id: 1,
    name: 'Academy 1',
    ownerName: 'Owner 1',
    phone: '9876500010',
    whatsapp: null,
    email: 'office1@test.local',
    address: '1 Main Road, Chennai',
    loginEmail: 'academy1@test.local',
  });
  assert.equal(res.body.markitechWhatsapp, '+919876543210');
  assert.equal(res.body.profile.password_hash, undefined);
});

test("the Home header's logo: the academy's own, or null when it has none", async () => {
  assert.deepEqual((await as(await tokenFor(1)).get('/profile/logo')).body, { logoUrl: null });
  const res = await as(await tokenFor(2)).get('/profile/logo?academyId=1');
  assert.equal(res.status, 200);
  assert.deepEqual(res.body, { logoUrl: 'data:image/png;base64,iVBORw0KGgo=' }, "academy 2's own logo");
  assert.equal((await request(app).get('/api/academy/profile/logo')).status, 401);
});

test('profile needs a login', async () => {
  const res = await request(app).get('/api/academy/profile');
  assert.equal(res.status, 401);
});

test("tenant isolation: academy 2's token only ever sees academy 2's profile", async () => {
  const res = await as(await tokenFor(2)).get('/profile?academyId=1');
  assert.equal(res.body.profile.id, 2);
  assert.equal(res.body.profile.whatsapp, '9123456780');
});

test('change password: this phone stays logged in, every other phone is logged out', async () => {
  const thisPhone = await tokenFor(1);
  const otherPhone = await tokenFor(1);

  const res = await as(thisPhone).post('/auth/change-password', {
    currentPassword: PASSWORD,
    newPassword: NEW_PASSWORD,
  });
  assert.equal(res.status, 200);
  const fresh = res.body.token;
  assert.equal(jwt.decode(fresh).academyId, 1);
  assert.equal(jwt.decode(fresh).exp, undefined, 'still no expiry time');
  assert.ok(await checkPassword(NEW_PASSWORD, academies.get(1).password_hash));

  assert.equal((await as(fresh).get('/auth/me')).status, 200, 'the fresh token works');
  assert.equal((await as(otherPhone).get('/auth/me')).status, 401, 'the other phone is logged out');
  assert.equal((await as(thisPhone).get('/auth/me')).status, 401, 'the old token on this phone ends too');
});

test('change password needs the current password and a good new one', async () => {
  const token = await tokenFor(1);
  const empty = await as(token).post('/auth/change-password', { newPassword: NEW_PASSWORD });
  assert.equal(empty.body.error.field, 'currentPassword');

  const wrong = await as(token).post('/auth/change-password', {
    currentPassword: 'not my password',
    newPassword: NEW_PASSWORD,
  });
  assert.equal(wrong.body.error.code, 'WRONG_PASSWORD');

  const short = await as(token).post('/auth/change-password', {
    currentPassword: PASSWORD,
    newPassword: 'short',
  });
  assert.equal(short.body.error.code, 'WEAK_PASSWORD');
  assert.equal(short.body.error.field, 'newPassword');

  const same = await as(token).post('/auth/change-password', {
    currentPassword: PASSWORD,
    newPassword: PASSWORD,
  });
  assert.equal(same.body.error.code, 'SAME_PASSWORD');

  assert.ok(await checkPassword(PASSWORD, academies.get(1).password_hash), 'nothing changed');
});

test("tenant isolation: changing academy 1's password leaves academy 2 logged in", async () => {
  const one = await tokenFor(1);
  const two = await tokenFor(2);
  await as(one).post('/auth/change-password', { currentPassword: PASSWORD, newPassword: NEW_PASSWORD });
  assert.equal((await as(two).get('/auth/me')).status, 200);
  assert.ok(await checkPassword(PASSWORD, academies.get(2).password_hash));
});
