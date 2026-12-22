// AOS26: in-app messages (Academy app #98, AD-20) on a REAL Postgres, called
// the way the app calls the routes. Send and Remind go in-app only: each
// family gets an inbox entry linked to its message-log row, with no FCM key
// set (so no push), and Messages sent shows the channel and Seen / Not seen,
// with search by student or test name and a per-student filter.
// Skipped unless AOS26_DB_TEST=1 (npm run test:db uses in-memory PGlite).

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';

const skip = process.env.AOS26_DB_TEST !== '1' && 'set AOS26_DB_TEST=1 and DATABASE_URL to run';
const stamp = (Date.now() % 1_000_000) + 21;

let app;
let query;
let pool;
let signToken;
let mail;
let whatsapp;

async function setup() {
  if (app) return;
  ({ query, pool } = await import('../config/db.js'));
  const { createApp } = await import('../app.js');
  ({ signToken } = await import('../middlewares/auth.js'));
  const { config } = await import('../config/env.js');
  const { sessionLookups } = await import('../services/session.service.js');
  const { memoryTransport, useTransports } = await import('../services/transport.js');
  config.fcm.serviceAccount = ''; // no FCM key: inbox only, the push is skipped
  // Email and WhatsApp are swapped so we can see nothing goes there; in-app
  // runs for real, so its inbox entries land in the database.
  mail = memoryTransport();
  whatsapp = memoryTransport();
  useTransports({ email: mail, whatsapp });
  sessionLookups.academy = async () => new Date('2026-01-01T00:00:00Z');
  app = createApp();
  await query(
    `INSERT INTO questions (level, type, numbers, answer)
     SELECT 2::smallint, 'add_sub', ARRAY[1, 2]::numeric[], 3
      WHERE NOT EXISTS (SELECT 1 FROM questions WHERE level = 2 AND type = 'add_sub')`,
  );
}

async function makeAcademy(n) {
  const { rows } = await query(
    `INSERT INTO academies (name, owner_name, phone, email, status, plan_ends_at, credits_total)
     VALUES ($1, 'Ravi', $2, $3, 'active', now() + interval '30 days', 50) RETURNING id`,
    [
      `Inbox Academy ${stamp}-${n}`,
      `4${String(stamp * 10 + n).padStart(9, '7')}`,
      `inbox${stamp}${n}@test.local`,
    ],
  );
  return Number(rows[0].id);
}

/** A student; `email` null means the family left no address at all. */
async function makeStudent(academyId, name, email) {
  const { rows } = await query(
    `INSERT INTO students (academy_id, name, level, roll_no, status, email)
     VALUES ($1, $2, 2, $3, 'active', $4) RETURNING id`,
    [academyId, name, `INB${stamp}-${name}`, email],
  );
  return Number(rows[0].id);
}

function api(academyId) {
  const token = signToken({ sub: String(academyId), role: 'academy', academyId }, null);
  const as = (req) => req.set('Authorization', `Bearer ${token}`);
  return {
    get: (path) => as(request(app).get(`/api/academy${path}`)),
    post: (path, body = {}) => as(request(app).post(`/api/academy${path}`)).send(body),
  };
}

async function sendTest(academyId, name, studentIds) {
  const made = await api(academyId).post('/assessments', {
    name,
    timeLimitMinutes: 10,
    endsAt: new Date(Date.now() + 864e5).toISOString(),
    studentIds,
    countsByLevel: { 2: { addSub: 1 } },
  });
  assert.equal(made.status, 201, JSON.stringify(made.body));
  const res = await api(academyId).post(`/assessments/${made.body.assessment.id}/send`);
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return { id: made.body.assessment.id, res };
}

const messages = async (academyId, qs = '') => {
  const res = await api(academyId).get(`/promote/messages${qs}`);
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return res.body.data;
};

after(async () => pool?.end());

test('Send and Remind go in-app only, and Messages sent shows In-app · Not seen', { skip }, async () => {
  await setup();
  const A = await makeAcademy(1);
  const asha = await makeStudent(A, `Asha ${stamp}`, `asha${stamp}@test.local`);
  const ravi = await makeStudent(A, `Ravi ${stamp}`, null); // no email: still gets it in-app

  const { id, res } = await sendTest(A, `Weekly ${stamp}`, [asha, ravi]);
  assert.deepEqual(res.body.messages, { sent: 2, failed: 0 });
  const remind = await api(A).post(`/assessments/${id}/remind`);
  assert.equal(remind.status, 200, JSON.stringify(remind.body));
  assert.deepEqual(remind.body.messages, { sent: 2, failed: 0 });
  assert.deepEqual([mail.sent, whatsapp.sent], [[], []], 'no email or WhatsApp to families');

  const rows = await messages(A);
  assert.equal(rows.length, 4);
  for (const m of rows) {
    assert.equal(m.channel, 'in_app');
    assert.equal(m.channelWords, 'In-app');
    assert.equal(m.recipient, 'Student app');
    assert.equal(m.status, 'sent');
    assert.equal(m.about, `Weekly ${stamp}`);
    assert.equal(m.seenAt, null);
    assert.equal(m.seenWords, 'Not seen');
    // The detail view shows the text the family got.
    assert.ok(m.text?.includes(`Weekly ${stamp}`), m.text);
  }
  assert.deepEqual(rows.map((m) => m.triggerWords).sort(), [
    'Assessment reminder',
    'Assessment reminder',
    'Assessment sent',
    'Assessment sent',
  ]);

  // One inbox entry per in-app message, linked to its log row and student.
  const inbox = await query(
    `SELECT i.student_id, n.trigger FROM inbox_entries i
       JOIN notification_logs n ON n.id = i.notification_log_id
      WHERE i.academy_id = $1 ORDER BY i.id`,
    [A],
  );
  assert.equal(inbox.rows.length, 4);
  assert.deepEqual(
    inbox.rows.filter((r) => Number(r.student_id) === ravi).map((r) => r.trigger),
    ['assessment_sent', 'assessment_reminder'],
  );

  // Once the Student app opens one (#86 sets seen_at), it reads Seen.
  const one = rows[0];
  await query(`UPDATE inbox_entries SET seen_at = now() WHERE notification_log_id = $1`, [one.id]);
  const again = (await messages(A)).find((m) => m.id === one.id);
  assert.equal(again.seenWords, 'Seen');
  assert.ok(again.seenAt);
});

test(
  'Messages sent searches by student name, test name or what it was, and filters by student',
  { skip },
  async () => {
    await setup();
    const A = await makeAcademy(2);
    const anu = await makeStudent(A, `Anu ${stamp}`, null);
    const bala = await makeStudent(A, `Bala ${stamp}`, null);
    await sendTest(A, `Spelling ${stamp}`, [anu]);
    const { id } = await sendTest(A, `Tables ${stamp}`, [anu, bala]);
    await api(A).post(`/assessments/${id}/remind`);

    const names = (rows) => rows.map((m) => `${m.studentName}|${m.about}|${m.trigger}`).sort();
    assert.deepEqual(names(await messages(A, `?search=bala`)), [
      `Bala ${stamp}|Tables ${stamp}|assessment_reminder`,
      `Bala ${stamp}|Tables ${stamp}|assessment_sent`,
    ]);
    assert.deepEqual(names(await messages(A, `?search=${encodeURIComponent(`spelling ${stamp}`)}`)), [
      `Anu ${stamp}|Spelling ${stamp}|assessment_sent`,
    ]);
    assert.equal((await messages(A, '?search=reminder')).length, 2, 'by the trigger words');
    assert.equal((await messages(A, `?studentId=${anu}`)).length, 3);
    assert.deepEqual(names(await messages(A, `?studentId=${anu}&search=tables`)), [
      `Anu ${stamp}|Tables ${stamp}|assessment_reminder`,
      `Anu ${stamp}|Tables ${stamp}|assessment_sent`,
    ]);
    assert.deepEqual(await messages(A, '?search=%25'), [], 'a % is a letter, not a wildcard');

    const bad = await api(A).get('/promote/messages?studentId=abc');
    assert.equal(bad.status, 400, JSON.stringify(bad.body));
  },
);

test(
  "tenant isolation: another academy can't see this academy's messages, even by student id",
  { skip },
  async () => {
    await setup();
    const A = await makeAcademy(3);
    const B = await makeAcademy(4);
    const kid = await makeStudent(A, `Kiran ${stamp}`, null);
    await sendTest(A, `Private ${stamp}`, [kid]);

    assert.equal((await messages(A)).length, 1);
    assert.deepEqual(await messages(B), []);
    assert.deepEqual(await messages(B, `?studentId=${kid}`), []);
    assert.deepEqual(await messages(B, `?search=${encodeURIComponent(`Private ${stamp}`)}`), []);
  },
);
