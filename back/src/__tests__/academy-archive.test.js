// AOS26: archive an academy (D-77). Archive only moves the academy to the
// bottom of the Academies list with an Archived badge: its standing, logins
// and students keep working, and unarchive puts it back.
// Runs against an in-memory PGlite database (or real Postgres when DATABASE_URL is set).

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';

let pool;
let query;
let app;
let auth;

const get = (p) => auth(request(app).get(`/api/owner${p}`));
const post = (p, body = {}) => auth(request(app).post(`/api/owner${p}`).send(body));

async function academy(name, i) {
  const { rows } = await query(
    `INSERT INTO academies (name, owner_name, phone, email, status, student_limit, credits_total, credits_used, plan_ends_at)
     VALUES ($1, 'Owner', $2, $3, 'active', 5, 100, 0, now() + interval '30 days') RETURNING id`,
    [name, `98764${String(52000 + i)}`, `archive${i}@test.local`],
  );
  return Number(rows[0].id);
}

before(async () => {
  if (!process.env.AOS26_DB_TEST) process.env.AOS26_DB_TEST = '1';
  ({ pool, query } = await import('../config/db.js'));
  const { createApp } = await import('../app.js');
  const { signToken } = await import('../middlewares/auth.js');
  const { sessionLookups } = await import('../services/session.service.js');
  const { rows } = await query(
    `INSERT INTO owners (name, email, password_hash) VALUES ('Test Owner', 'owner-archive@test.local', 'x') RETURNING id`,
  );
  const owner = rows[0].id;
  sessionLookups.owner = async (id) => (id === owner ? new Date('2026-01-01T00:00:00Z') : undefined);
  const token = signToken({ sub: owner, role: 'owner' });
  auth = (req) => req.set('Authorization', `Bearer ${token}`);
  app = createApp();
});

after(async () => {
  await pool?.end();
});

test('an archived academy moves to the bottom of the list and keeps its standing; unarchive puts it back', async () => {
  const first = await academy('Archive Test Aaa', 1);
  await academy('Archive Test Bbb', 2);
  const names = async () =>
    (await get('/academies?search=Archive%20Test').expect(200)).body.academies.map((a) => a.name);
  assert.deepEqual(await names(), ['Archive Test Aaa', 'Archive Test Bbb']);

  const archived = (await post(`/academies/${first}/archive`).expect(200)).body.academy;
  assert.ok(archived.archivedAt);
  assert.equal(archived.standing, 'active');
  assert.equal(archived.actions.addStudent.ok, true);
  assert.deepEqual(await names(), ['Archive Test Bbb', 'Archive Test Aaa']);

  // Archiving twice keeps the first date.
  const again = (await post(`/academies/${first}/archive`).expect(200)).body.academy;
  assert.equal(again.archivedAt, archived.archivedAt);

  const back = (await post(`/academies/${first}/unarchive`).expect(200)).body.academy;
  assert.equal(back.archivedAt, null);
  assert.deepEqual(await names(), ['Archive Test Aaa', 'Archive Test Bbb']);
});

test('archive of an unknown academy is a 404', async () => {
  const res = await post('/academies/999999/archive');
  assert.equal(res.status, 404);
});
