// AOS26: exam results in the Student app, and the one message that they are
// out (student app #26), on a REAL Postgres, called the way the app calls it
// (seam 1). Skipped unless AOS26_DB_TEST=1 (npm run test:db uses in-memory PGlite).

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';

const skip = process.env.AOS26_DB_TEST !== '1' && 'set AOS26_DB_TEST=1 and DATABASE_URL to run';
const stamp = (Date.now() % 1_000_000) + 311;

let app;
let query;
let pool;
let results;
let signToken;
let academyId;
let ownerId;
let exam;
const students = {};

const one = async (sql, params) => Number((await query(sql, params)).rows[0].id);

before(async () => {
  if (skip) return;
  ({ query, pool } = await import('../config/db.js'));
  ({ signToken } = await import('../middlewares/auth.js'));
  results = await import('../services/competition.messages.js');
  const { createApp } = await import('../app.js');
  app = createApp();
  // An owner's id is a UUID, so not through one().
  ({ id: ownerId } = (
    await query(`INSERT INTO owners (name, email, password_hash) VALUES ('Owner', $1, 'x') RETURNING id`, [
      `results${stamp}@test.local`,
    ])
  ).rows[0]);
  academyId = await one(
    `INSERT INTO academies (name, owner_name, phone, email, status, plan_ends_at)
     VALUES ('Sri Abacus Academy', 'Sri', $1, $2, 'active', now() + interval '30 days') RETURNING id`,
    [`1${String(stamp).padStart(9, '6')}`, `resultsacademy${stamp}@test.local`],
  );
  exam = await one(
    `INSERT INTO competitions (public_code, name, exam_opens_at, exam_closes_at, time_limit_minutes, seats,
                               question_count, status, marked_at)
     VALUES ($1, 'District Speed Cup', '2026-01-20T10:00+05:30', '2026-01-20T12:00+05:30', 30, 100, 100,
             'marked', now() - interval '2 days') RETURNING id`,
    [`RS${stamp}`],
  );
  for (const [name, paid, score] of [
    ['Anu', true, 94],
    ['Ravi', true, null], // Absent
    ['Unpaid', false, null],
  ]) {
    const id = await one(
      `INSERT INTO students (academy_id, name, level, roll_no, login_username, status)
       VALUES ($1, $2, 2, $3, $3, 'active') RETURNING id`,
      [academyId, name, `RS${stamp}${name}`],
    );
    students[name] = id;
    const registration = await one(
      `INSERT INTO registrations (competition_id, student_id, academy_id, level, slot, paid)
       VALUES ($1, $2, $3, 2, 10, $4) RETURNING id`,
      [exam, id, academyId, paid],
    );
    if (score !== null) {
      await query(
        `INSERT INTO competition_attempts (registration_id, status, started_at, submitted_at, time_taken_seconds,
                                           score, rank_in_level)
         VALUES ($1, 'marked', now() - interval '3 days', now() - interval '3 days', 1120, $2, 3)`,
        [registration, score],
      );
    }
  }
});

after(async () => pool?.end());

const call = (name, path) =>
  request(app)
    .get(`/api/student${path}`)
    .set(
      'Authorization',
      `Bearer ${signToken({ sub: String(students[name]), role: 'student', academyId, studentId: students[name] }, null)}`,
    );
const competition = async (name) => (await call(name, '/competitions')).body.competitions[0];
const messages = async (name) => (await call(name, '/messages')).body.messages;
const release = () =>
  request(app)
    .put(`/api/owner/competitions/${exam}/release`)
    .set('Authorization', `Bearer ${signToken({ sub: ownerId, role: 'owner' })}`)
    .send({ at: 'now' });

test('nothing before the release; after it marks, time, rank and one message', { skip }, async () => {
  await results.sendResultMessages();
  const before = await competition('Anu');
  assert.equal(before.state, 'handed_in');
  assert.equal(before.result, null);
  assert.ok(!JSON.stringify(before).includes('94'));
  assert.deepEqual(await messages('Anu'), []);

  const released = await release();
  assert.equal(released.status, 200, JSON.stringify(released.body));
  // The clock comes by every minute, and may come by twice at once.
  await Promise.all([results.sendResultMessages(), results.sendResultMessages()]);
  assert.equal((await release()).status, 409, 'released once');
  await results.sendResultMessages();

  const out = await competition('Anu');
  assert.equal(out.state, 'results_out');
  assert.deepEqual(out.result, { score: 94, outOf: 100, timeTakenSeconds: 1120, rankInLevel: 3 });
  const [message, ...more] = await messages('Anu');
  assert.deepEqual(more, []);
  assert.equal(message.kind, 'result');
  assert.equal(message.competitionId, exam);
  assert.equal(message.title, 'District Speed Cup results are out');
  assert.match(message.text, /Anu/);

  // Absent: told too, with no marks.
  const absent = await competition('Ravi');
  assert.equal(absent.state, 'absent');
  assert.equal(absent.result, null);
  assert.equal((await messages('Ravi')).length, 1);
  assert.doesNotMatch((await messages('Ravi'))[0].text, /marks|rank/);

  assert.deepEqual(await messages('Unpaid'), []);
});

test('a message that failed is tried again', { skip }, async () => {
  const { notificationStore } = await import('../models/notification.model.js');
  const { resendMessage } = await import('../services/messaging.service.js');
  const [{ id }] = await messages('Anu');
  await query(`DELETE FROM inbox_entries WHERE notification_log_id = $1`, [id]);
  await query(`UPDATE notification_logs SET status = 'failed', tries = 1 WHERE id = $1`, [id]);
  assert.deepEqual(await messages('Anu'), []);
  assert.ok((await notificationStore.listToRetry(['in_app'])).includes(id));
  await resendMessage(id);
  assert.equal((await messages('Anu')).length, 1);
});

test('results released long before this message existed stay quiet', { skip }, async () => {
  await query(`DELETE FROM notification_logs WHERE student_id = $1`, [students.Anu]);
  await query(`UPDATE competitions SET results_released_at = now() - interval '2 days' WHERE id = $1`, [
    exam,
  ]);
  await results.sendResultMessages();
  assert.deepEqual(await messages('Anu'), []);
});
