// AOS26: the family reads its messages in the Student app (student app #18), on
// a REAL Postgres: the Academy app's routes send them, the Student app's
// routes read them (seam 1).
// Skipped unless AOS26_DB_TEST=1 (npm run test:db uses in-memory PGlite).

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';

const skip = process.env.AOS26_DB_TEST !== '1' && 'set AOS26_DB_TEST=1 and DATABASE_URL to run';
const stamp = (Date.now() % 1_000_000) + 181;

let app;
let query;
let pool;
let signToken;
let examDetailsMessage;
let sendFamilyMessages;
let academyId;
let anu;
let ravi;

const one = async (sql, params) => Number((await query(sql, params)).rows[0].id);
const makeStudent = (name) =>
  one(
    `INSERT INTO students (academy_id, name, level, roll_no, status)
     VALUES ($1, $2, 2, $3, 'active') RETURNING id`,
    [academyId, name, `MSG${stamp}-${name}`],
  );

before(async () => {
  if (skip) return;
  ({ query, pool } = await import('../config/db.js'));
  const { createApp } = await import('../app.js');
  ({ signToken } = await import('../middlewares/auth.js'));
  ({ examDetailsMessage } = await import('../services/competition.messages.js'));
  ({ sendFamilyMessages } = await import('../services/familyMessage.service.js'));
  const { config } = await import('../config/env.js');
  const { sessionLookups } = await import('../services/session.service.js');
  config.fcm.serviceAccount = ''; // inbox only, no push
  sessionLookups.academy = async () => new Date('2026-01-01T00:00:00Z');
  app = createApp();
  await query(
    `INSERT INTO questions (level, type, numbers, answer)
     SELECT 2::smallint, 'add_sub', ARRAY[1, 2]::numeric[], 3
      WHERE NOT EXISTS (SELECT 1 FROM questions WHERE level = 2 AND type = 'add_sub')`,
  );
  academyId = await one(
    `INSERT INTO academies (name, owner_name, phone, email, status, plan_ends_at, credits_total)
     VALUES ('Sri Abacus Academy', 'Sri', $1, $2, 'active', now() + interval '30 days', 50) RETURNING id`,
    [`5${String(stamp).padStart(9, '3')}`, `messages${stamp}@test.local`],
  );
  anu = await makeStudent('Anu Kumar');
  ravi = await makeStudent('Ravi Kumar');
});

after(async () => pool?.end());

const student = (id) => {
  const token = signToken({ sub: String(id), role: 'student', studentId: id, academyId }, null);
  return (method, path) =>
    request(app)[method](`/api/student${path}`).set('Authorization', `Bearer ${token}`);
};
const academy = async (method, path, body, status = 200) => {
  const token = signToken({ sub: String(academyId), role: 'academy', academyId }, null);
  const res = await request(app)
    [method](`/api/academy${path}`)
    .set('Authorization', `Bearer ${token}`)
    .send(body);
  assert.equal(res.status, status, JSON.stringify(res.body));
  return res.body;
};
const messagesOf = async (id) => {
  const res = await student(id)('get', '/messages');
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return res.body.messages;
};
const sendTest = async (name, studentIds) => {
  const { assessment } = await academy(
    'post',
    '/assessments',
    {
      name,
      timeLimitMinutes: 10,
      endsAt: new Date(Date.now() + 864e5).toISOString(),
      studentIds,
      countsByLevel: { 2: { addSub: 1 } },
    },
    201,
  );
  await academy('post', `/assessments/${assessment.id}/send`);
  return assessment.id;
};

test('a message names the test it is about, newest first, without a web link', { skip }, async () => {
  const assessmentId = await sendTest('Weekly 15', [anu]);
  await academy('post', `/assessments/${assessmentId}/remind`);

  const [reminder, sent, ...rest] = await messagesOf(anu);
  assert.deepEqual(rest, []);
  assert.deepEqual([reminder.kind, sent.kind], ['reminder', 'test']);
  assert.equal(sent.title, 'Weekly 15: a test for Anu Kumar');
  assert.match(sent.text, /Sri Abacus Academy has sent Anu Kumar a test: Weekly 15 \(10 minutes\)\./);
  assert.ok(!Number.isNaN(Date.parse(sent.sentAt)));
  for (const m of [reminder, sent]) {
    assert.doesNotMatch(m.text, /https?:|Open it in/);
    assert.equal(m.seen, false);
  }

  // The id opens the test on the student's own routes.
  const { toTake } = (await student(anu)('get', '/tests')).body;
  assert.equal(toTake.length, 1);
  assert.deepEqual([reminder.testId, sent.testId], [toTake[0].id, toTake[0].id]);
});

test('opening a message shows Seen to the academy; loading the list does not', { skip }, async () => {
  const [newest, older] = await messagesOf(anu);
  const seenWords = async () => {
    const { data } = await academy('get', `/promote/messages?studentId=${anu}`);
    return Object.fromEntries(data.map((m) => [m.id, m.seenWords]));
  };
  assert.deepEqual(await seenWords(), { [newest.id]: 'Not seen', [older.id]: 'Not seen' });

  const res = await student(anu)('post', `/messages/${newest.id}/seen`);
  assert.deepEqual([res.status, res.body], [200, { ok: true }]);
  assert.deepEqual(await seenWords(), { [newest.id]: 'Seen', [older.id]: 'Not seen' });
  assert.deepEqual(
    (await messagesOf(anu)).map((m) => m.seen),
    [true, false],
  );

  // Opening it again keeps the first time.
  const seenAt = async () =>
    (await query('SELECT seen_at FROM inbox_entries WHERE notification_log_id = $1', [newest.id])).rows[0]
      .seen_at;
  const first = await seenAt();
  assert.equal((await student(anu)('post', `/messages/${newest.id}/seen`)).status, 200);
  assert.deepEqual(await seenAt(), first);
});

test("a student can never read or open another student's messages", { skip }, async () => {
  assert.deepEqual(await messagesOf(ravi), []);
  const older = (await messagesOf(anu)).find((m) => !m.seen);
  assert.equal((await student(ravi)('post', `/messages/${older.id}/seen`)).status, 404);
  assert.equal((await messagesOf(anu)).find((m) => m.id === older.id).seen, false);
  assert.equal((await student(ravi)('post', '/messages/abc/seen')).status, 404);
});

test('a message sent before the app was there loses its old link and certificate', { skip }, async () => {
  const kid = await makeStudent('Meena');
  await sendTest('Old words', [kid]);
  await query(
    `UPDATE notification_logs
        SET body = E'Take it.\\n\\nOpen it in the Student app: https://x.test/a/AST-1\\n\\nSri. The certificate is in the Student app.'
      WHERE student_id = $1`,
    [kid],
  );
  assert.equal((await messagesOf(kid))[0].text, 'Take it.\n\nSri.');
});

test('promotions and exam details have their own kind; a removed test has no id', { skip }, async () => {
  const kid = await makeStudent('Kiran');
  const assessmentId = await sendTest('Removed', [kid, ravi]);
  await academy('post', '/promote', { studentIds: [kid], reason: 'Ready' });
  const { rows } = await query(
    `INSERT INTO competitions (public_code, name, exam_opens_at, exam_closes_at, time_limit_minutes, seats, question_count)
     VALUES ($1, 'State Open', '2027-01-20T04:30:00Z', '2027-01-20T06:30:00Z', 30, 10, 1) RETURNING *`,
    [`MSG${Date.now()}`],
  );
  const [comp] = rows;
  const reg = { id: 9, student_id: kid, student_name: 'Kiran', academy_id: academyId, slot: 10 };
  await sendFamilyMessages([examDetailsMessage(comp, reg)]);
  await sendFamilyMessages([examDetailsMessage(comp, reg, { changed: true })]);
  await query('DELETE FROM attempts WHERE assessment_id = $1 AND student_id = $2', [assessmentId, kid]);

  const messages = await messagesOf(kid);
  assert.deepEqual(
    messages.map((m) => [m.kind, m.testId]),
    [
      ['competition', null],
      ['competition', null],
      ['level', null],
      ['test', null],
    ],
  );
  // No certificates in the app (SD-1), so the message must not promise one.
  assert.doesNotMatch(messages[2].text, /certificate/i);
});
