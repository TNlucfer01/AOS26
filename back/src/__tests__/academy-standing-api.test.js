// AOS26: Academy standing through the API (spec #44, tickets #46 to #48).
// Runs against an in-memory PGlite database (or real Postgres when DATABASE_URL is set).
//
// The key case: an academy whose plan end date has passed while its row still
// says status = 'active' (no code ever writes 'expired'). D-26 says it is
// read-only at once.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';

let pool;
let query;
let app;
let auth;

const get = (p) => auth(request(app).get(`/api/owner${p}`));
const post = (p, body = {}) => auth(request(app).post(`/api/owner${p}`).send(body));

let n = 0;
/** A new academy row. `ends` is SQL for plan_ends_at. */
async function academy({ status = 'active', ends = "now() + interval '30 days'", limit = 5 } = {}) {
  n += 1;
  const { rows } = await query(
    `INSERT INTO academies (name, owner_name, phone, email, status, student_limit, credits_total, credits_used, plan_ends_at)
     VALUES ($1, 'Owner', $2, $3, $4, $5, 100, 0, ${ends}) RETURNING id`,
    [`Standing Academy ${n}`, `98765${String(43000 + n)}`, `standing${n}@test.local`, status, limit],
  );
  return Number(rows[0].id);
}

const student = (academyId, i) => ({
  academyId,
  name: `Student ${'ABCDEFGHIJ'[i]}`,
  fatherName: 'Ravi',
  motherName: 'Sita',
  parentPhone: `98765${String(10000 + i)}`,
  whatsapp: `98765${String(10000 + i)}`,
  email: `standing-student${i}@test.local`,
  level: 1,
});

before(async () => {
  if (!process.env.AOS26_DB_TEST) process.env.AOS26_DB_TEST = '1';
  ({ pool, query } = await import('../config/db.js'));
  const { createApp } = await import('../app.js');
  const { signToken } = await import('../middlewares/auth.js');
  const { sessionLookups } = await import('../services/session.service.js');

  const { rows } = await query(
    `INSERT INTO owners (name, email, password_hash) VALUES ('Test Owner', 'owner-standing@test.local', 'x') RETURNING id`,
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

// ---- ticket #46: students ----------------------------------------------------

test('an academy whose plan has ended cannot add a student, though its row still says active', async () => {
  const id = await academy({ ends: "now() - interval '1 day'" });
  const res = await post('/students', student(id, 1));
  assert.equal(res.status, 409, JSON.stringify(res.body));
  assert.equal(res.body.error.code, 'NOT_ACTIVE');
  assert.equal(res.body.error.field, 'academyId');
  assert.match(res.body.error.message, /Renew the plan first/);
});

test('an academy that has not paid yet cannot add a student', async () => {
  const id = await academy({ status: 'pending_payment', ends: 'NULL' });
  const res = await post('/students', student(id, 2));
  assert.equal(res.status, 409);
  assert.equal(res.body.error.code, 'NOT_STARTED');
});

test('a waiting student cannot be approved once the plan ends, and can after a renewal', async () => {
  const id = await academy();
  const created = await post('/students', student(id, 3));
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const sid = created.body.student.id;
  assert.equal(created.body.student.status, 'waiting_approval');

  await query(`UPDATE academies SET plan_ends_at = now() - interval '1 minute' WHERE id = $1`, [id]);
  const refused = await post(`/students/${sid}/approve`);
  assert.equal(refused.status, 409, JSON.stringify(refused.body));
  assert.equal(refused.body.error.code, 'NOT_ACTIVE');
  assert.equal((await get(`/students/${sid}`)).body.student.status, 'waiting_approval');

  // A renewal moves the plan end date forward again.
  await query(`UPDATE academies SET plan_ends_at = now() + interval '30 days' WHERE id = $1`, [id]);
  const approved = await post(`/students/${sid}/approve`);
  assert.equal(approved.status, 200, JSON.stringify(approved.body));
  assert.equal(approved.body.student.status, 'active');
});

// ---- ticket #47: the other server checks --------------------------------------

test('the Active and Expired filters follow the plan end date, not the stored status', async () => {
  const ended = await academy({ ends: "now() - interval '2 days'" });
  const running = await academy();
  const ids = async (status) => (await get(`/academies?status=${status}`)).body.academies.map((a) => a.id);
  const active = await ids('active');
  const expired = await ids('expired');
  assert.ok(active.includes(running) && !active.includes(ended));
  assert.ok(expired.includes(ended) && !expired.includes(running));
  assert.equal((await get(`/academies/${ended}`)).body.academy.status, 'expired');
});

test('the dashboard counts an ended plan as expired', async () => {
  const before = (await get('/dashboard')).body;
  await academy({ ends: "now() - interval '3 days'" });
  const after = (await get('/dashboard')).body;
  assert.equal(after.expiredAcademies, before.expiredAcademies + 1);
  assert.equal(after.activeAcademies, before.activeAcademies);
});

test('the dashboard counts active and waiting students, not archived ones', async () => {
  const id = await academy();
  const before = (await get('/dashboard')).body.students;
  for (const [i, status] of ['active', 'waiting_approval', 'archived'].entries()) {
    await query(
      `INSERT INTO students (academy_id, name, level, roll_no, status, archived_at, email)
       VALUES ($1, 'Counted', 1, $2, $3, CASE WHEN $3 = 'archived' THEN now() END, $4)`,
      [id, `COUNT${id}-${i}`, status, `counted${id}-${i}@test.local`],
    );
  }
  assert.equal((await get('/dashboard')).body.students, before + 2);
});

test('an expired academy cannot buy an add-on, but the owner can still move its plan end date', async () => {
  const id = await academy({ ends: "now() - interval '1 day'" });
  const addon = await post(`/academies/${id}/addons`, { addonId: 1 });
  assert.equal(addon.status, 409);
  assert.equal(addon.body.error.code, 'NOT_ACTIVE');

  const nextMonth = new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10);
  const limits = await post(`/academies/${id}/limits`, { planEndsOn: nextMonth, reason: 'Paid in person' });
  assert.equal(limits.status, 200, JSON.stringify(limits.body));
  assert.equal((await get(`/academies/${id}`)).body.academy.status, 'active');
});

// ---- #48: the API sends the standing and what the academy can do --------------

test('the academy page and the names list say what an expired academy can do', async () => {
  const id = await academy({ ends: "now() - interval '1 day'" });

  const one = (await get(`/academies/${id}`).expect(200)).body.academy;
  assert.equal(one.standing, 'expired');
  assert.equal(one.standingWords, 'Expired');
  assert.equal(one.actions.addStudent.ok, false);
  assert.match(one.actions.addStudent.reason, /can't add students: its plan ended on/);
  assert.equal(one.actions.renew.ok, true);
  assert.equal(one.actions.editStudent.ok, true);

  const listed = (await get('/academies/names').expect(200)).body.academies.find((a) => a.id === id);
  assert.equal(listed.standing, 'expired');
  assert.equal(listed.actions.addStudent.ok, false);
});

test('a paused academy shows "Login paused" first but expiry still blocks', async () => {
  const id = await academy({ ends: "now() - interval '1 day'" });
  await query(`UPDATE academies SET login_paused_at = now(), login_paused_reason = 'Test' WHERE id = $1`, [
    id,
  ]);
  const one = (await get(`/academies/${id}`).expect(200)).body.academy;
  assert.equal(one.standing, 'paused');
  assert.equal(one.standingWords, 'Login paused');
  assert.equal(one.actions.addStudent.ok, false);
});

test('an active academy can add students', async () => {
  const id = await academy();
  const one = (await get(`/academies/${id}`).expect(200)).body.academy;
  assert.equal(one.standing, 'active');
  assert.equal(one.actions.addStudent.ok, true);
  assert.equal(one.actions.recordFirstPayment.ok, false);
});
