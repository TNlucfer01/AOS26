// AOS26: M01 owner login tests. A pretend owner table in memory stands in
// for Postgres, so these run anywhere with `npm test`.

import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../app.js';
import { config } from '../config/env.js';
import { ownerStore } from '../models/owner.model.js';
import { MAX_WRONG_TRIES } from '../services/login.lock.js';
import { sessionLookups } from '../services/session.service.js';
import { hashPassword } from '../services/password.service.js';
import { mailer } from '../services/mail.service.js';

const ID = '44444444-4444-4444-8444-444444444444';
const PASSWORD = 'correct horse 42';
const HASH = await hashPassword(PASSWORD);

let owner; // the one row of the pretend table
let sentMail; // emails "sent" during a test

beforeEach(() => {
  owner = {
    id: ID,
    name: 'Test Owner',
    email: 'owner@markitech.in',
    password_hash: HASH,
    failed_logins: 0,
    locked_until: null,
    last_login_at: null,
    password_changed_at: new Date('2026-01-01T00:00:00Z'),
  };
  sentMail = [];
});

// The same rules as the SQL in models/owner.model.js, on the pretend row.
Object.assign(ownerStore, {
  async findByLogin(email) {
    return owner.email.toLowerCase() === email.toLowerCase() ? { ...owner } : undefined;
  },
  async findById(id) {
    return id === owner.id ? { ...owner } : undefined;
  },
  async recordWrongPassword() {
    owner.failed_logins += 1;
    if (owner.failed_logins >= MAX_WRONG_TRIES) {
      owner.failed_logins = 0;
      owner.locked_until = new Date(Date.now() + 15 * 60 * 1000);
    }
    return owner.locked_until && owner.locked_until > new Date() ? owner.locked_until : null;
  },
  async recordLogin() {
    Object.assign(owner, { failed_logins: 0, locked_until: null, last_login_at: new Date() });
    return true;
  },
  async setPassword(before, hash) {
    Object.assign(owner, { password_hash: hash, password_changed_at: new Date(), locked_until: null });
    return owner.password_changed_at;
  },
  async updateDetails(id, details) {
    if (id !== owner.id) return undefined;
    Object.assign(owner, { name: details.name, email: details.email, phone: details.phone });
    return { ...owner };
  },
});
sessionLookups.owner = async (id) => (id === owner.id ? owner.password_changed_at : undefined);
mailer.send = async (message) => sentMail.push(message);

const app = createApp();

function login(agent, email = owner.email, password = PASSWORD) {
  return agent.post('/api/owner/auth/login').send({ email, password });
}

test('right email and password: logged in with an httpOnly cookie', async () => {
  const agent = request.agent(app);
  const res = await login(agent, 'OWNER@markitech.in'); // capital letters don't matter
  assert.equal(res.status, 200);
  assert.equal(res.body.owner.email, 'owner@markitech.in');
  assert.equal(res.body.owner.password_hash, undefined);
  const cookie = res.headers['set-cookie'][0];
  assert.match(cookie, /aos26_session=/);
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /SameSite=Lax/);

  const me = await agent.get('/api/owner/auth/me');
  assert.equal(me.status, 200);
  assert.equal(me.body.owner.name, 'Test Owner');
  assert.ok(owner.last_login_at, 'last login time is saved');
});

test('wrong password and unknown email get the same answer', async () => {
  const wrong = await login(request(app), owner.email, 'not it at all');
  const unknown = await login(request(app), 'nobody@example.com', 'not it at all');
  assert.equal(wrong.status, 401);
  assert.equal(unknown.status, 401);
  assert.equal(wrong.body.error.message, 'Wrong email or password.');
  assert.deepEqual(wrong.body, unknown.body);
});

test('missing fields name the field', async () => {
  const res = await request(app).post('/api/owner/auth/login').send({ email: '', password: 'x' });
  assert.equal(res.status, 400);
  assert.equal(res.body.error.field, 'email');
});

test('5 wrong tries lock login for 15 minutes, even with the right password', async () => {
  for (let i = 1; i < MAX_WRONG_TRIES; i++) {
    assert.equal((await login(request(app), owner.email, 'wrong password')).status, 401);
  }
  const fifth = await login(request(app), owner.email, 'wrong password');
  assert.equal(fifth.status, 423);
  assert.equal(fifth.body.error.code, 'ACCOUNT_LOCKED');
  assert.ok(fifth.body.error.retryAfterSeconds > 14 * 60);

  const right = await login(request(app));
  assert.equal(right.status, 423, 'still locked with the right password');
});

test('a good login clears the wrong-try count', async () => {
  await login(request(app), owner.email, 'wrong password');
  await login(request(app));
  assert.equal(owner.failed_logins, 0);
});

test('logout clears the cookie, so /me says log in again', async () => {
  const agent = request.agent(app);
  await login(agent);
  const out = await agent.post('/api/owner/auth/logout');
  assert.equal(out.status, 200);
  assert.equal((await agent.get('/api/owner/auth/me')).status, 401);
});

test('forgot password: same answer for any email, link only to the owner', async () => {
  const unknown = await request(app).post('/api/owner/auth/forgot-password').send({ email: 'x@y.com' });
  assert.equal(unknown.status, 200);
  assert.equal(sentMail.length, 0);

  const known = await request(app).post('/api/owner/auth/forgot-password').send({ email: owner.email });
  assert.deepEqual(known.body, unknown.body);
  assert.equal(sentMail.length, 1);
  assert.equal(sentMail[0].to, owner.email);
  assert.match(sentMail[0].text, /\/reset-password\?token=/);
});

async function resetToken() {
  await request(app).post('/api/owner/auth/forgot-password').send({ email: owner.email });
  const link = sentMail.at(-1).text.match(/token=(\S+)/)[1];
  return decodeURIComponent(link);
}

test('reset link sets a new password, works once, and logs out old sessions', async () => {
  const agent = request.agent(app);
  await login(agent);
  const token = await resetToken();

  // Old session tokens are made before the change, so wait into the next second.
  await new Promise((r) => setTimeout(r, 1100));

  const res = await request(app)
    .post('/api/owner/auth/reset-password')
    .send({ token, password: 'a brand new password' });
  assert.equal(res.status, 200);

  assert.equal((await agent.get('/api/owner/auth/me')).status, 401, 'old session refused');
  assert.equal((await login(request(app))).status, 401, 'old password refused');
  assert.equal((await login(request(app), owner.email, 'a brand new password')).status, 200);

  const again = await request(app)
    .post('/api/owner/auth/reset-password')
    .send({ token, password: 'another new password' });
  assert.equal(again.status, 400);
  assert.equal(again.body.error.code, 'RESET_LINK_EXPIRED', 'a used link stops working');
});

test('reset refuses a made-up link and a short password', async () => {
  const fake = await request(app)
    .post('/api/owner/auth/reset-password')
    .send({ token: 'abc.def.ghi', password: 'long enough password' });
  assert.equal(fake.body.error.code, 'RESET_LINK_EXPIRED');

  const short = await request(app)
    .post('/api/owner/auth/reset-password')
    .send({ token: await resetToken(), password: 'short' });
  assert.equal(short.status, 400);
  assert.equal(short.body.error.field, 'password');
});

test('owner account phone accepts any 10-digit number and rejects <10 or >10 digits', async () => {
  const agent = request.agent(app);
  assert.equal((await login(agent)).status, 200);

  for (const bad of ['123456789', '12345678901']) {
    const res = await agent.put('/api/owner/account').send({
      name: owner.name,
      email: owner.email,
      phone: bad,
    });
    assert.equal(res.status, 400, bad);
    assert.equal(res.body.error.field, 'phone');
  }

  for (const good of ['0123456789', '3456789012']) {
    const res = await agent.put('/api/owner/account').send({
      name: owner.name,
      email: owner.email,
      phone: good,
    });
    assert.equal(res.status, 200, good);
    assert.equal(res.body.owner.phone, good);
  }
});

// ---- The website's copy on another site (Firebase Hosting) ----

// What a browser adds to a call from a page on another site.
const fromSite = (origin) => ({ 'Sec-Fetch-Site': 'cross-site', Origin: origin });
const OURS = fromSite(config.corsOrigins[0]);
const NOT_OURS = fromSite('https://not-ours.example');

const cookieOf = (res) => res.headers['set-cookie'][0];

test('a login from our website on another site gets a cookie that comes back from there', async () => {
  const res = await login(request(app)).set(OURS);
  assert.equal(res.status, 200);
  assert.equal(res.headers['access-control-allow-origin'], OURS.Origin);
  for (const part of [/HttpOnly/, /Secure/, /SameSite=None/, /Partitioned/]) {
    assert.match(cookieOf(res), part);
  }

  const cookie = cookieOf(res).split(';')[0];
  const me = await request(app).get('/api/owner/auth/me').set({ ...OURS, Cookie: cookie });
  assert.equal(me.status, 200);

  // The browser only drops a cookie when it is cleared the way it was set.
  const out = await request(app).post('/api/owner/auth/logout').set(OURS);
  assert.match(cookieOf(out), /SameSite=None/);
  assert.match(cookieOf(out), /Partitioned/);
});

test("a site that isn't ours can't use the login cookie, and never gets one it could use", async () => {
  const res = await login(request(app)).set(NOT_OURS);
  assert.equal(res.headers['access-control-allow-origin'], undefined);
  assert.match(cookieOf(res), /SameSite=Lax/);

  const cookie = cookieOf(res).split(';')[0];
  const me = await request(app).get('/api/owner/auth/me').set({ ...NOT_OURS, Cookie: cookie });
  assert.equal(me.status, 401);
  const noOrigin = { 'Sec-Fetch-Site': 'cross-site', Cookie: cookie }; // e.g. an <img> on their page
  assert.equal((await request(app).get('/api/owner/auth/me').set(noOrigin)).status, 401);
});

test('the website on the same address as the API keeps its cookie as it was', async () => {
  const same = { 'Sec-Fetch-Site': 'same-origin', Origin: config.corsOrigins[0] };
  const res = await login(request(app)).set(same);
  assert.match(cookieOf(res), /SameSite=Lax/);
  assert.doesNotMatch(cookieOf(res), /Partitioned/);

  const cookie = cookieOf(res).split(';')[0];
  assert.equal((await request(app).get('/api/owner/auth/me').set({ ...same, Cookie: cookie })).status, 200);
});
