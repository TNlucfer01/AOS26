// AOS26: Messages sent proves where each message went (Academy app #116) on a
// REAL Postgres, called the way the app calls the route (seam 1): channel,
// destination, result, the reason when it failed, and when an in-app message
// was seen. Another academy's token sees none of it.
// Skipped unless AOS26_DB_TEST=1 (npm run test:db uses in-memory PGlite).

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';

const skip = process.env.AOS26_DB_TEST !== '1' && 'set AOS26_DB_TEST=1 and DATABASE_URL to run';
const stamp = (Date.now() % 1_000_000) + 23;

let app;
let query;
let pool;
let signToken;

after(async () => pool?.end());

async function setup() {
  if (app) return;
  ({ query, pool } = await import('../config/db.js'));
  const { createApp } = await import('../app.js');
  ({ signToken } = await import('../middlewares/auth.js'));
  const { sessionLookups } = await import('../services/session.service.js');
  sessionLookups.academy = async () => new Date('2026-01-01T00:00:00Z');
  app = createApp();
}

let academies = 0;
async function makeAcademy() {
  academies += 1;
  const { rows } = await query(
    `INSERT INTO academies (name, owner_name, phone, email, status, plan_ends_at)
     VALUES ($1, 'Ravi', $2, $3, 'active', now() + interval '30 days') RETURNING id`,
    [
      `Delivery Academy ${stamp}-${academies}`,
      `1${String(stamp * 10 + academies).padStart(9, '3')}`,
      `deliv${stamp}${academies}@test.local`,
    ],
  );
  return Number(rows[0].id);
}

async function makeStudent(academyId, name) {
  const roll = `DL${stamp}${academyId}`;
  const { rows } = await query(
    `INSERT INTO students (academy_id, name, level, roll_no, login_username, status)
     VALUES ($1, $2, 1, $3, $3, 'active') RETURNING id`,
    [academyId, name, roll],
  );
  return Number(rows[0].id);
}

async function log(academyId, studentId, fields) {
  const { rows } = await query(
    `INSERT INTO notification_logs (academy_id, student_id, trigger, channel, status, recipient, error, about, sent_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, CASE WHEN $5 = 'sent' THEN now() END) RETURNING id`,
    [
      academyId,
      studentId,
      fields.trigger,
      fields.channel,
      fields.status,
      fields.recipient ?? null,
      fields.error ?? null,
      fields.about ?? null,
    ],
  );
  return Number(rows[0].id);
}

const messages = (academyId, qs = '') =>
  request(app)
    .get(`/api/academy/promote/messages${qs}`)
    .set(
      'Authorization',
      `Bearer ${signToken({ sub: String(academyId), role: 'academy', academyId }, null)}`,
    );

test('each message says channel, destination, result, reason and when it was seen', { skip }, async () => {
  await setup();
  const A = await makeAcademy();
  const asha = await makeStudent(A, 'Asha K.');
  const email = await log(A, asha, {
    trigger: 'login_details',
    channel: 'email',
    status: 'sent',
    recipient: 'asha.p@gmail.com',
  });
  const whatsapp = await log(A, asha, {
    trigger: 'login_details',
    channel: 'whatsapp',
    status: 'failed',
    recipient: '9876543210',
    error: 'number not on WhatsApp',
  });
  const inApp = await log(A, asha, {
    trigger: 'assessment_sent',
    channel: 'in_app',
    status: 'sent',
    recipient: 'Student app',
    about: 'Weekly 14',
  });
  await query(
    `INSERT INTO inbox_entries (notification_log_id, student_id, academy_id, seen_at)
     VALUES ($1, $2, $3, '2026-12-19T05:00:00Z')`,
    [inApp, asha, A],
  );

  const res = await messages(A, `?studentId=${asha}`);
  assert.equal(res.status, 200, JSON.stringify(res.body));
  const byId = Object.fromEntries(res.body.data.map((m) => [m.id, m]));

  assert.equal(byId[email].channelWords, 'Email');
  assert.equal(byId[email].recipient, 'asha.p@gmail.com');
  assert.equal(byId[email].status, 'sent');
  assert.equal(byId[email].error, null);

  assert.equal(byId[whatsapp].channelWords, 'WhatsApp');
  assert.equal(byId[whatsapp].recipient, '9876543210');
  assert.equal(byId[whatsapp].status, 'failed');
  assert.equal(byId[whatsapp].error, 'number not on WhatsApp');

  assert.equal(byId[inApp].channelWords, 'Student app');
  assert.equal(byId[inApp].seenAt, '2026-12-19T05:00:00.000Z');
  assert.equal(byId[inApp].seenWords, 'Seen');
  assert.ok(!JSON.stringify(res.body).includes('"null"'), 'no "null" text anywhere');
});

test("another academy's token can't see these messages", { skip }, async () => {
  await setup();
  const A = await makeAcademy();
  const B = await makeAcademy();
  const ravi = await makeStudent(A, 'Ravi S.');
  await log(A, ravi, { trigger: 'login_details', channel: 'email', status: 'sent', recipient: 'ravi@x.com' });

  const theirs = await messages(B, `?studentId=${ravi}`);
  assert.equal(theirs.status, 200, JSON.stringify(theirs.body));
  assert.deepEqual(theirs.body.data, []);
  const all = await messages(B);
  assert.ok(!all.body.data.some((m) => m.studentId === ravi));
});
