// AOS26: the login rules on a REAL Postgres, the same table of cases for the
// owner, academy and student logins (services/account.login.js). A password
// check is slow, so each case changes the login after it was read and before
// the right password is accepted. Skipped unless AOS26_DB_TEST=1.

import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';

const skip = process.env.AOS26_DB_TEST !== '1' && 'set AOS26_DB_TEST=1 and DATABASE_URL to run';
const stamp = Date.now() % 1_000_000;
const PASSWORD = 'the right pass 42';
const NEW_PASSWORD = 'another good pass 7';

let app;
let query;
const logins = {}; // owner, academy, student: { store, table, id, send(password) }

/** Runs `change` right after the store has read the login, once. */
function afterRead(store, change) {
  const real = store.findByLogin;
  store.findByLogin = async (username) => {
    store.findByLogin = real;
    const row = await real.call(store, username);
    await change();
    return row;
  };
}

before(async () => {
  if (skip) return;
  ({ query } = await import('../config/db.js'));
  const { createApp } = await import('../app.js');
  const { hashPassword } = await import('../services/password.service.js');
  const { ownerStore } = await import('../models/owner.model.js');
  const { academyLoginStore } = await import('../models/academyLogin.model.js');
  const { studentLoginStore } = await import('../models/studentLogin.model.js');
  app = createApp();
  const hash = await hashPassword(PASSWORD);
  const idOf = async (sql, values) => (await query(sql, values)).rows[0].id;
  const mail = (who) => `rules-${who}-${stamp}@test.local`;

  const ownerId = await idOf(
    `INSERT INTO owners (name, email, password_hash) VALUES ('Rules owner', $1, $2) RETURNING id`,
    [mail('owner'), hash],
  );
  const academyId = await idOf(
    `INSERT INTO academies (name, owner_name, phone, email, status, plan_ends_at, student_limit,
                            login_username, password_hash)
     VALUES ($1, 'Owner', $2, $3, 'active', now() + interval '30 days', 10, $3, $4) RETURNING id`,
    [`Rules ${stamp}`, `5${String(stamp).padStart(9, '1')}`, mail('academy'), hash],
  );
  const roll = `RULE${stamp}`;
  const studentId = await idOf(
    `INSERT INTO students (academy_id, name, level, roll_no, status, login_username, password_hash)
     VALUES ($1, 'Asha', 1, $2, 'active', $2, $3) RETURNING id`,
    [academyId, roll, hash],
  );
  const send = (role, body) => (password) =>
    request(app)
      .post(`/api/${role}/auth/login`)
      .send({ ...body, password });
  Object.assign(logins, {
    owner: { store: ownerStore, table: 'owners', id: ownerId, send: send('owner', { email: mail('owner') }) },
    academy: {
      store: academyLoginStore,
      table: 'academies',
      id: academyId,
      send: send('academy', { email: mail('academy') }),
    },
    student: {
      store: studentLoginStore,
      table: 'students',
      id: studentId,
      send: send('student', { rollNumber: roll }),
    },
  });
});

for (const who of ['owner', 'academy', 'student']) {
  test(`${who}: a lock that comes during the password check stays`, { skip }, async () => {
    const { store, table, id, send } = logins[who];
    afterRead(store, () =>
      query(`UPDATE ${table} SET locked_until = now() + interval '15 minutes' WHERE id = $1`, [id]),
    );
    const res = await send(PASSWORD);
    assert.equal(res.status, 423, JSON.stringify(res.body));
    assert.equal(res.body.error.code, 'ACCOUNT_LOCKED');
    assert.equal((await send(PASSWORD)).status, 423, 'still locked');
    await query(`UPDATE ${table} SET locked_until = NULL WHERE id = $1`, [id]);
    assert.equal((await send(PASSWORD)).status, 200);
  });

  test(`${who}: a password replaced during the check no longer logs in`, { skip }, async () => {
    const { store, table, id, send } = logins[who];
    const { rows } = await query(`SELECT password_hash FROM ${table} WHERE id = $1`, [id]);
    afterRead(store, () => query(`UPDATE ${table} SET password_hash = 'replaced' WHERE id = $1`, [id]));
    const res = await send(PASSWORD);
    assert.equal(res.status, 401, JSON.stringify(res.body));
    assert.equal(res.body.error.code, 'WRONG_LOGIN');
    await query(`UPDATE ${table} SET password_hash = $2 WHERE id = $1`, [id, rows[0].password_hash]);
  });

  test(`${who}: 5 wrong passwords lock the login, and a right one clears the count`, { skip }, async () => {
    const { table, id, send } = logins[who];
    for (let i = 1; i < 5; i += 1) assert.equal((await send('wrong one')).status, 401);
    assert.equal((await send(PASSWORD)).status, 200);
    for (let i = 1; i < 5; i += 1) assert.equal((await send('wrong one')).status, 401);
    assert.equal((await send('wrong one')).status, 423);
    assert.equal((await send(PASSWORD)).status, 423);
    await query(`UPDATE ${table} SET locked_until = NULL WHERE id = $1`, [id]);
  });
}

for (const who of ['owner', 'academy']) {
  test(`${who}: a new password is refused when another was set meanwhile`, { skip }, async () => {
    const { store, table, id } = logins[who];
    const read = await store.findById(id);
    assert.ok(await store.setPassword(read, 'first'));
    assert.equal(await store.setPassword(read, 'second'), undefined);
    const { rows } = await query(`SELECT password_hash FROM ${table} WHERE id = $1`, [id]);
    assert.equal(rows[0].password_hash, 'first');
    assert.ok(await store.setPassword({ ...read, password_hash: 'first' }, read.password_hash));
  });

  test(`${who}: one reset link pressed twice at once sets one password`, { skip }, async () => {
    const { mailer } = await import('../services/mail.service.js');
    const real = mailer.send;
    let text;
    mailer.send = async (m) => (text = m.text);
    const auth = `/api/${who}/auth`;
    try {
      await request(app)
        .post(`${auth}/forgot-password`)
        .send({ email: `rules-${who}-${stamp}@test.local` });
    } finally {
      mailer.send = real;
    }
    const token = decodeURIComponent(text.match(/token=(\S+)/)[1]);
    const press = () => request(app).post(`${auth}/reset-password`).send({ token, password: NEW_PASSWORD });
    const both = await Promise.all([press(), press()]);
    assert.deepEqual(both.map((r) => r.status).sort(), [200, 400]);
    assert.equal((await logins[who].send(NEW_PASSWORD)).status, 200);
  });
}
