// AOS26: phone alerts (student app #20) on a REAL Postgres: the Student app's
// route registers a phone, the Academy app's routes send, and a stand-in for
// Google records which phones get an alert (seam 1). Nothing leaves this computer.
// Skipped unless AOS26_DB_TEST=1 (npm run test:db uses in-memory PGlite).

import { test, before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import request from 'supertest';

const skip = process.env.AOS26_DB_TEST !== '1' && 'set AOS26_DB_TEST=1 and DATABASE_URL to run';
const stamp = (Date.now() % 1_000_000) + 201;

const realFetch = globalThis.fetch;
let app;
let query;
let pool;
let signToken;
let academyId;
let made = 0;

// What Google answers for a phone; any other phone works.
let refusals = {};
let alerts = [];
const gone = {
  status: 404,
  body: { error: { status: 'NOT_FOUND', details: [{ errorCode: 'UNREGISTERED' }] } },
};
const answer = (status, body) => new Response(JSON.stringify(body), { status });

async function fakeGoogle(url, options) {
  if (String(url).includes('oauth2')) return answer(200, { access_token: 'tok', expires_in: 3600 });
  const { message } = JSON.parse(options.body);
  alerts.push(message);
  const refusal = refusals[message.token];
  if (refusal === 'no answer') throw new Error('network down');
  return refusal ? answer(refusal.status, refusal.body) : answer(200, { name: 'sent' });
}

before(async () => {
  if (skip) return;
  ({ query, pool } = await import('../config/db.js'));
  const { createApp } = await import('../app.js');
  ({ signToken } = await import('../middlewares/auth.js'));
  const { config } = await import('../config/env.js');
  const { sessionLookups } = await import('../services/session.service.js');
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  config.fcm.serviceAccount = JSON.stringify({
    project_id: 'test-project',
    client_email: 'push@test-project.iam.gserviceaccount.com',
    private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }),
  });
  globalThis.fetch = fakeGoogle;
  sessionLookups.academy = async () => new Date('2026-01-01T00:00:00Z');
  app = createApp();
  await query(
    `INSERT INTO questions (level, type, numbers, answer)
     SELECT 2::smallint, 'add_sub', ARRAY[1, 2]::numeric[], 3
      WHERE NOT EXISTS (SELECT 1 FROM questions WHERE level = 2 AND type = 'add_sub')`,
  );
  const { rows } = await query(
    `INSERT INTO academies (name, owner_name, phone, email, status, plan_ends_at, credits_total)
     VALUES ('Sri Abacus Academy', 'Sri', $1, $2, 'active', now() + interval '30 days', 50) RETURNING id`,
    [`3${String(stamp).padStart(9, '2')}`, `phones${stamp}@test.local`],
  );
  academyId = Number(rows[0].id);
});

beforeEach(() => {
  alerts = [];
  refusals = {};
});

after(async () => {
  globalThis.fetch = realFetch;
  await pool?.end();
});

async function makeStudent(name) {
  const { rows } = await query(
    `INSERT INTO students (academy_id, name, level, roll_no, status)
     VALUES ($1, $2, 2, $3, 'active') RETURNING id`,
    [academyId, name, `PHN${stamp}-${(made += 1)}`],
  );
  return Number(rows[0].id);
}

const phone = (name) => `${name}-${stamp}`;
const asStudent = (studentId) => {
  const token = signToken({ sub: String(studentId), role: 'student', studentId, academyId }, null);
  return (method, path) =>
    request(app)[method](`/api/student${path}`).set('Authorization', `Bearer ${token}`);
};
const register = (studentId, body) => asStudent(studentId)('put', '/phone').send(body);
const registered = async (studentId, token) => {
  const res = await register(studentId, { token });
  assert.deepEqual([res.status, res.body], [200, { ok: true }]);
};

/** Sends a new test to the student; returns the phones that Google was asked to alert. */
async function sendTest(studentId, name = 'Weekly 15') {
  alerts = [];
  const token = signToken({ sub: String(academyId), role: 'academy', academyId }, null);
  const post = (path, body) =>
    request(app).post(`/api/academy${path}`).set('Authorization', `Bearer ${token}`).send(body);
  const draft = await post('/assessments', {
    name,
    timeLimitMinutes: 10,
    endsAt: new Date(Date.now() + 864e5).toISOString(),
    studentIds: [studentId],
    countsByLevel: { 2: { addSub: 1 } },
  });
  assert.equal(draft.status, 201, JSON.stringify(draft.body));
  const sent = await post(`/assessments/${draft.body.assessment.id}/send`);
  assert.deepEqual(sent.body.messages, { sent: 1, failed: 0 }, 'an alert never fails the message');
  return alerts.map((a) => a.token).sort();
}

test('every phone of the family gets an alert that names its message', { skip }, async () => {
  const anu = await makeStudent('Anu');
  await registered(anu, phone('mother'));
  await registered(anu, phone('father'));
  await registered(anu, phone('father')); // the app registers each time it opens
  assert.deepEqual(await sendTest(anu), [phone('father'), phone('mother')]);

  const { rows } = await query('SELECT notification_log_id AS id FROM inbox_entries WHERE student_id = $1', [
    anu,
  ]);
  const [alert] = alerts;
  assert.deepEqual(alert.data, { logId: String(rows[0].id) });
  assert.equal(alert.notification.title, 'Weekly 15: a test for Anu');
  assert.match(alert.notification.body, /^Sri Abacus Academy has sent Anu a test/, 'no greeting first');
  assert.equal(alert.android.priority, 'high', 'a sleeping phone gets it at once');
});

test("another child's login moves the phone to that child", { skip }, async () => {
  const anu = await makeStudent('Anu');
  const ravi = await makeStudent('Ravi');
  await registered(anu, phone('shared'));
  await registered(ravi, phone('shared'));
  assert.deepEqual(await sendTest(anu), []);
  assert.deepEqual(await sendTest(ravi), [phone('shared')]);
});

test('a phone that is gone is forgotten, and the other phones still get theirs', { skip }, async () => {
  const anu = await makeStudent('Anu');
  for (const name of ['1-gone', '2-no-answer', '3-busy', '4-good']) await registered(anu, phone(name));
  refusals = {
    [phone('1-gone')]: gone,
    [phone('2-no-answer')]: 'no answer',
    [phone('3-busy')]: { status: 503, body: { error: { status: 'UNAVAILABLE' } } },
  };
  const all = ['1-gone', '2-no-answer', '3-busy', '4-good'].map(phone);
  assert.deepEqual(await sendTest(anu), all);
  assert.deepEqual(await sendTest(anu, 'Weekly 16'), all.slice(1), 'only the gone phone is forgotten');
});

test('a new login stops alerts on phones that still have the old one', { skip }, async () => {
  const anu = await makeStudent('Anu');
  await registered(anu, phone('old-login'));
  await query(`UPDATE students SET password_changed_at = now() WHERE id = $1`, [anu]);
  assert.deepEqual(await sendTest(anu), []);
  await registered(anu, phone('old-login')); // logged in again
  assert.deepEqual(await sendTest(anu, 'Weekly 16'), [phone('old-login')]);
});

test('a login limited to a running test can still take over the phone', { skip }, async () => {
  const anu = await makeStudent('Anu');
  const ravi = await makeStudent('Ravi');
  await registered(anu, phone('paused'));
  await sendTest(ravi);
  const { toTake } = (await asStudent(ravi)('get', '/tests')).body;
  const started = await asStudent(ravi)('post', `/tests/${toTake[0].id}/start`).send({
    phoneKey: 'a'.repeat(32),
    takeOver: true,
  });
  assert.equal(started.status, 200, JSON.stringify(started.body));
  await query('UPDATE academies SET login_paused_at = now() WHERE id = $1', [academyId]);
  try {
    await registered(ravi, phone('paused'));
  } finally {
    await query('UPDATE academies SET login_paused_at = NULL WHERE id = $1', [academyId]);
  }
  assert.deepEqual(await sendTest(anu), []);
});

test('a phone needs a login and a token', { skip }, async () => {
  const anu = await makeStudent('Anu');
  for (const body of [{}, { token: ' ' }, { token: 5 }, { token: 'x'.repeat(5000) }]) {
    assert.equal((await register(anu, body)).status, 400);
  }
  assert.equal((await request(app).put('/api/student/phone').send({ token: 'x' })).status, 401);
});
