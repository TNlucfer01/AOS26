// AOS26: the example answers the Student app's tests are built on. This file
// checks that the real server still answers like them: the same keys and kinds of
// values, and the same status and code for every refusal.
//
// The app repo holds a copy: aos_student_app/testing/server_examples.json. When an
// answer changes on purpose, write the examples again, run `npm run format`, then copy the file:
//   AOS26_WRITE_EXAMPLES=1 AOS26_DB_TEST=1 node --test src/__tests__/db-student-app-examples.test.js
// Skipped unless AOS26_DB_TEST=1 (npm run test:db uses in-memory PGlite).

import { test, before, after, mock } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { checkExamples, routesWithoutExample } from './helpers/examples.js';

const skip = process.env.AOS26_DB_TEST !== '1' && 'set AOS26_DB_TEST=1 to run';
const file = new URL('./student-app-examples.json', import.meta.url);
const stamp = (Date.now() % 1_000_000) + 313;
const at = (hhmmss) => new Date(`2033-01-20T${hhmmss}+05:30`);
const setClock = (hhmmss) => mock.timers.setTime(at(hhmmss).getTime());

let app;
let query;
let pool;
let token;
let examId;
let testId;
let overId;
let academyId;
let studentId;
const calls = [];

before(async () => {
  if (skip) return;
  ({ query, pool } = await import('../config/db.js'));
  const { createApp } = await import('../app.js');
  const { signToken } = await import('../middlewares/auth.js');
  app = createApp();
  mock.timers.enable({ apis: ['Date'], now: at('09:00:00') });
  const one = async (sql, params) => Number((await query(sql, params)).rows[0].id);
  for (let i = 0; i < 2; i += 1) {
    await query(`INSERT INTO questions (level, type, numbers, answer) VALUES (2, 'add_sub', '{4,5}', 9)`);
  }
  academyId = await one(
    `INSERT INTO academies (name, owner_name, phone, email, status, plan_ends_at)
     VALUES ('Sri Abacus Academy', 'Sri', $1, $2, 'active', '2034-01-01') RETURNING id`,
    [`5${String(stamp).padStart(9, '3')}`, `examples${stamp}@test.local`],
  );
  const { hashPassword } = await import('../services/password.service.js');
  studentId = await one(
    `INSERT INTO students (academy_id, name, level, roll_no, status, login_username, password_hash)
     VALUES ($1, 'Anu Kumar', 2, $2, 'active', $2, $3) RETURNING id`,
    [academyId, `EX${stamp}`, await hashPassword('anu password')],
  );
  const give = async (name, endsAt) => {
    const id = await one(
      `INSERT INTO assessments (academy_id, public_code, name, levels, time_limit_minutes, question_counts,
                                status, sent_at, ends_at)
       VALUES ($1, $2, $3, '{2}', 10, '{"add_sub": 2}', 'sent', $4, $5) RETURNING id`,
      [academyId, `EX${stamp}${name}`, name, at('08:00:00'), endsAt],
    );
    for (const position of [1, 2]) {
      await query(
        `INSERT INTO assessment_questions (assessment_id, level, position, type, numbers, answer)
         VALUES ($1, 2, $2, 'add_sub', '{77,11}', 88)`,
        [id, position],
      );
    }
    return one(
      `INSERT INTO attempts (assessment_id, student_id, academy_id, level, status)
       VALUES ($1, $2, $3, 2, 'assigned') RETURNING id`,
      [id, studentId, academyId],
    );
  };
  testId = await give('Weekly 15', at('12:00:00'));
  overId = await give('Weekly 14', at('09:10:00'));
  examId = await one(
    `INSERT INTO competitions (public_code, name, exam_opens_at, exam_closes_at, time_limit_minutes, seats,
                               question_count, status)
     VALUES ($1, 'State Open', $2, $3, 30, 100, 2, 'registration_open') RETURNING id`,
    [`EX${stamp}`, at('10:00:00'), at('11:00:00')],
  );
  await query(
    `INSERT INTO registrations (competition_id, student_id, academy_id, level, slot, paid)
     VALUES ($1, $2, $3, 2, 10, true)`,
    [examId, studentId, academyId],
  );
  token = signToken({ sub: 'someone-else', role: 'student', academyId, studentId }, null);
});

after(async () => {
  mock.timers.reset();
  await pool?.end();
});

const call = async (method, path, body) => {
  const sent = request(app)[method](`/api/student/${path}`).set('Authorization', `Bearer ${token}`);
  calls.push({ method: sent.method, url: sent.url });
  const res = await sent.send(body);
  return { status: res.status, body: res.body };
};
const phoneKey = 'phone-1';

/** Every answer the app gets while a family uses it, by a name. */
async function useTheApp() {
  const real = {};
  const testCall = (method, path, body) => call(method, `tests/${testId}${path}`, { phoneKey, ...body });
  const exam = (path, body) => call('post', `competitions/${examId}/${path}`, { phoneKey, ...body });

  real['test: hand in before Start'] = await testCall('post', '/hand-in');
  real['tests: to take'] = await call('get', 'tests');
  const paper = (real['test: start'] = await testCall('post', '/start'));
  const [q1, q2] = paper.body.questions.map((q) => q.id);
  real['test: answer'] = await testCall('put', `/answers/${q1}`, { answer: 88, secondsLeft: 500 });
  real['test: another answer'] = await testCall('put', `/answers/${q1}`, { answer: 80 });
  real['test: answers together'] = await testCall('post', '/answers', {
    answers: [
      { questionId: q1, answer: 88, timeTakenMs: 1500, secondsLeft: 500 },
      { questionId: q1, answer: 80, timeTakenMs: 1500, secondsLeft: 490 },
    ],
  });
  real['tests: running'] = await call('get', 'tests');
  real['test: woke up on the old phone'] = await testCall('post', '/start', {
    phoneKey: 'phone-2',
    takeOver: false,
  });
  setClock('09:12:00');
  real['test: Late answer'] = await testCall('put', `/answers/${q2}`, { answer: 80, secondsLeft: 60 });
  real['test: hand in'] = await testCall('post', '/hand-in');
  real['test: answer after the end'] = await testCall('put', `/answers/${q2}`, { answer: 80 });
  real['test: review before it ended'] = await testCall('get', '');
  real['test: start after it ended'] = await call('post', `tests/${overId}/start`, { phoneKey });

  real['competitions: coming'] = await call('get', 'competitions');
  real['exam: start before the Slot'] = await exam('start');
  setClock('10:00:00');
  const { tickCompetitions } = await import('../services/competition.lifecycle.js');
  await tickCompetitions(new Date());
  // GitHub's tests share one database, so make the drawn sums known.
  await query(
    `UPDATE competition_papers SET type = 'add_sub', numbers = '{4,5}', answer = 9 WHERE competition_id = $1`,
    [examId],
  );
  real['exam: answer before Start'] = await exam('answer', { paperId: 1, answerGiven: 9 });
  const sums = (real['exam: start'] = await exam('start'));
  const answer = { paperId: sums.body.questions[0].id, answerGiven: 9 };
  real['exam: answer'] = await exam('answer', answer);
  real['exam: answers together'] = await exam('answers', {
    answers: [answer, { ...answer, answerGiven: 8 }],
  });
  real['competitions: running'] = await call('get', 'competitions');
  real['exam: hand in on the old phone'] = await exam('submit', { phoneKey: 'phone-2' });
  real['exam: hand in'] = await exam('submit');
  real['exam: start after hand-in'] = await exam('start');
  await query(`UPDATE competitions SET status = 'results_released' WHERE id = $1`, [examId]);
  await query(
    `UPDATE competition_attempts SET score = 1, rank_in_level = 1
      WHERE registration_id = (SELECT id FROM registrations WHERE competition_id = $1)`,
    [examId],
  );
  real['competitions: results out'] = await call('get', 'competitions');

  setClock('12:30:00');
  await query(`UPDATE assessments SET status = 'closed' WHERE academy_id = $1`, [academyId]);
  real['tests: finished'] = await call('get', 'tests');
  real['test: review after it ended'] = await testCall('get', '');
  real['month'] = await call('get', 'month');

  const logIn = (password) => call('post', 'auth/login', { rollNumber: `EX${stamp}`, password });
  real['login: wrong password'] = await logIn('not-this-one');
  const login = await logIn('anu password');
  // A login token never goes into the saved examples.
  real['login'] = { ...login, body: { ...login.body, token: 'a-login-token' } };
  const { studentLoginLink } = await import('../services/login.link.js');
  const saved = await query('SELECT password_hash FROM students WHERE id = $1', [studentId]);
  const { key } = studentLoginLink(studentId, saved.rows[0].password_hash);
  const byLink = await call('post', 'auth/link', { key });
  real['login: by the link in the message'] = {
    ...byLink,
    body: { ...byLink.body, token: 'a-login-token' },
  };
  real['login: a link that no longer works'] = await call('post', 'auth/link', { key: 'an-old-key' });
  real['me'] = await call('get', 'auth/me');
  real['phone: register'] = await call('put', 'phone', { token: `phone-${stamp}` });
  const { config } = await import('../config/env.js');
  config.studentApp = { newestVersion: '1.2.0', downloadUrl: 'https://example.test/app' };
  real['app version'] = await call('get', 'app-version');

  const { rows } = await query(
    `INSERT INTO notification_logs (academy_id, student_id, trigger, channel, recipient, subject, body, status,
                                    assessment_id)
     SELECT academy_id, student_id, 'assessment_sent', 'in_app', 'app', 'New test', 'Weekly 15 is here.', 'sent',
            assessment_id
       FROM attempts WHERE id = $1 RETURNING id`,
    [testId],
  );
  const { inboxStore } = await import('../models/inbox.model.js');
  await inboxStore.add({ logId: rows[0].id, studentId, academyId });
  real['messages'] = await call('get', 'messages');
  real['messages: seen'] = await call('post', `messages/${rows[0].id}/seen`);
  return real;
}

test('the real server answers like the examples of the Student app', { skip }, async (t) => {
  await checkExamples(t, file, await useTheApp());
  await t.test('every route of the Student app has an example', () => {
    assert.deepEqual(routesWithoutExample('student', calls), []);
  });
});
