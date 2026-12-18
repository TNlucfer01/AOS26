// AOS26: Academy app login on a REAL Postgres (all migrations applied),
// app ticket #3. Checks the SQL behind the login: the lock after 5 wrong
// passwords, and that a new login or a paused login from the owner's website
// ends the app's session (its token has no expiry time).
// Skipped unless AOS26_DB_TEST=1 (npm run test:db uses PGlite in memory).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';

const skip = process.env.AOS26_DB_TEST !== '1' && 'set AOS26_DB_TEST=1 and DATABASE_URL to run';
const stamp = Date.now() % 1_000_000;
const PASSWORD = 'academy pass 42';

let app;
let query;
let ownerToken;

async function setup() {
  ({ query } = await import('../config/db.js'));
  const { createApp } = await import('../app.js');
  const { signToken } = await import('../middlewares/auth.js');
  const { sessionLookups } = await import('../services/session.service.js');
  const { hashPassword } = await import('../services/password.service.js');
  const owner = (
    await query(
      `INSERT INTO owners (name, email, password_hash, phone, created_at)
       VALUES ('Login owner', $1, 'x', '+919800000001', now() - interval '10 years') RETURNING id`,
      [`loginowner${stamp}@test.local`],
    )
  ).rows[0].id;
  sessionLookups.owner = async (id) => (id === owner ? new Date('2026-01-01T00:00:00Z') : undefined);
  ownerToken = signToken({ sub: owner, role: 'owner' });
  const hash = await hashPassword(PASSWORD);
  const ids = {};
  for (const [key, status, ends] of [
    ['a', 'active', `now() + interval '30 days'`],
    ['b', 'active', `now() + interval '30 days'`],
    ['unpaid', 'pending_payment', 'NULL'],
  ]) {
    const email = `login-${key}-${stamp}@test.local`;
    ids[key] = (
      await query(
        `INSERT INTO academies (name, owner_name, phone, email, status, plan_ends_at, login_username, password_hash)
         VALUES ($1, 'Owner', $2, $3, $4, ${ends}, $3, $5) RETURNING id`,
        [`Login ${key} ${stamp}`, `9${stamp}${Object.keys(ids).length}`.slice(0, 10), email, status, hash],
      )
    ).rows[0].id;
  }
  app = createApp();
  return ids;
}

const email = (key) => `login-${key}-${stamp}@test.local`;
const login = (key, password = PASSWORD) =>
  request(app)
    .post('/api/academy/auth/login')
    .send({ email: email(key).toUpperCase(), password });
const me = (token) => request(app).get('/api/academy/auth/me').set('Authorization', `Bearer ${token}`);
const asOwner = (path, body = {}) =>
  request(app).post(`/api/owner${path}`).set('Authorization', `Bearer ${ownerToken}`).send(body);
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

test('Academy app login on a real database (#3)', { skip }, async (t) => {
  const ids = await setup();

  await t.test('logs in with the email in any capital letters; /me is this academy only', async () => {
    const a = await login('a');
    assert.equal(a.status, 200, JSON.stringify(a.body));
    assert.equal(a.body.academy.id, Number(ids.a));
    const b = await login('b');
    assert.equal((await me(a.body.token)).body.academy.id, Number(ids.a));
    assert.equal((await me(b.body.token)).body.academy.id, Number(ids.b));
  });

  await t.test('5 wrong passwords lock the login for 15 minutes; the right one waits too', async () => {
    for (let i = 1; i < 5; i += 1) assert.equal((await login('b', 'wrong one')).status, 401);
    const fifth = await login('b', 'wrong one');
    assert.equal(fifth.status, 423);
    assert.ok(fifth.body.error.retryAfterSeconds > 14 * 60);
    assert.equal((await login('b')).status, 423);
    const row = (await query(`SELECT failed_logins, locked_until FROM academies WHERE id = $1`, [ids.b]))
      .rows[0];
    assert.equal(row.failed_logins, 0, 'the count starts again after a lock');
    assert.ok(row.locked_until > new Date());
    // The owner sending a new login clears the lock.
    const sent = await asOwner(`/academies/${ids.b}/new-login`, { sendBy: [] });
    assert.equal(sent.status, 200, JSON.stringify(sent.body));
    const fresh = await request(app)
      .post('/api/academy/auth/login')
      .send({ email: email('b'), password: sent.body.login.password });
    assert.equal(fresh.status, 200);
  });

  await t.test('a new login from the owner ends every older app session', async () => {
    const { token } = (await login('a')).body;
    assert.equal((await me(token)).status, 200);
    await pause(1100); // tokens count whole seconds
    const sent = await asOwner(`/academies/${ids.a}/new-login`, { sendBy: [] });
    assert.equal(sent.status, 200, JSON.stringify(sent.body));
    const old = await me(token);
    assert.equal(old.status, 401);
    assert.equal(old.body.error.code, 'SESSION_EXPIRED');
    assert.equal((await login('a')).status, 401, 'the old password no longer works');
    const fresh = await request(app)
      .post('/api/academy/auth/login')
      .send({ email: email('a'), password: sent.body.login.password });
    assert.equal(fresh.status, 200);
    assert.equal((await me(fresh.body.token)).status, 200);
  });

  await t.test(
    'pausing logs the app out and the login shows the reason; unpausing lets it back in',
    async () => {
      const password = (await asOwner(`/academies/${ids.b}/new-login`, { sendBy: [] })).body.login.password;
      const signIn = () =>
        request(app)
          .post('/api/academy/auth/login')
          .send({ email: email('b'), password });
      const { token } = (await signIn()).body;
      const paused = await asOwner(`/academies/${ids.b}/pause`, { reason: 'Fees not received' });
      assert.equal(paused.status, 200, JSON.stringify(paused.body));
      assert.equal((await me(token)).status, 401);
      const blocked = await signIn();
      assert.equal(blocked.status, 403);
      assert.equal(blocked.body.error.code, 'LOGIN_PAUSED');
      assert.equal(blocked.body.error.reason, 'Fees not received');
      assert.ok(blocked.body.error.markitechWhatsapp, 'the owner phone from My account');
      await asOwner(`/academies/${ids.b}/unpause`);
      assert.equal((await signIn()).status, 200);
    },
  );

  await t.test('an academy that has not paid yet cannot log in', async () => {
    const res = await login('unpaid');
    assert.equal(res.status, 403);
    assert.equal(res.body.error.code, 'NOT_PAID');
  });
});
