// AOS26: a student sits an exam from the app (student app #24), on a REAL
// Postgres, called the way the app calls it (seam 1). Slot, deadline and the
// clock are in db-competition-attempt.test.js.
// Skipped unless AOS26_DB_TEST=1 (npm run test:db uses in-memory PGlite).

import { test, before, after, mock } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';

const skip = process.env.AOS26_DB_TEST !== '1' && 'set AOS26_DB_TEST=1 and DATABASE_URL to run';
const stamp = (Date.now() % 1_000_000) + 241;
const at = (hhmmss) => new Date(`2033-01-20T${hhmmss}+05:30`);
const setClock = (hhmmss) => mock.timers.setTime(at(hhmmss).getTime());

let app;
let query;
let pool;
let token;
let examId;

before(async () => {
  if (skip) return;
  ({ query, pool } = await import('../config/db.js'));
  const { createApp } = await import('../app.js');
  const { signToken } = await import('../middlewares/auth.js');
  app = createApp();
  const one = async (sql, params) => Number((await query(sql, params)).rows[0].id);
  for (let i = 0; i < 3; i += 1) {
    await query(`INSERT INTO questions (level, type, numbers, answer) VALUES (2, 'add_sub', '{4,5}', 9)`);
  }
  const academyId = await one(
    `INSERT INTO academies (name, owner_name, phone, email, status)
     VALUES ('Sri Abacus Academy', 'Sri', $1, $2, 'active') RETURNING id`,
    [`4${String(stamp).padStart(9, '2')}`, `sitexam${stamp}@test.local`],
  );
  const studentId = await one(
    `INSERT INTO students (academy_id, name, level, roll_no, status) VALUES ($1, 'Anu', 2, $2, 'active') RETURNING id`,
    [academyId, `SE${stamp}`],
  );
  examId = await one(
    `INSERT INTO competitions (public_code, name, exam_opens_at, exam_closes_at, time_limit_minutes, seats,
                               question_count, status)
     VALUES ($1, 'State Open', $2, $3, 30, 100, 3, 'registration_open') RETURNING id`,
    [`SE${stamp}`, at('10:00:00'), at('11:00:00')],
  );
  await query(
    `INSERT INTO registrations (competition_id, student_id, academy_id, level, slot, paid) VALUES ($1, $2, $3, 2, 10, true)`,
    [examId, studentId, academyId],
  );
  mock.timers.enable({ apis: ['Date'], now: at('10:00:00') });
  // The Paper is drawn when the first Slot opens, from every question of the
  // Level. GitHub's tests share one database, so make the drawn sums known.
  const { tickCompetitions } = await import('../services/competition.lifecycle.js');
  await tickCompetitions(new Date());
  await query(
    `UPDATE competition_papers SET type = 'add_sub', numbers = '{4,5}', answer = 9 WHERE competition_id = $1`,
    [examId],
  );
  token = signToken({ sub: 'someone-else', role: 'student', academyId, studentId }, null);
});

after(async () => {
  mock.timers.reset();
  await pool?.end();
});

const post = async (path, body, status = 200) => {
  const res = await request(app)
    .post(`/api/student/competitions/${examId}/${path}`)
    .set('Authorization', `Bearer ${token}`)
    .send(body);
  assert.equal(res.status, status, JSON.stringify(res.body));
  return status === 200 ? res.body : res.body.error.code;
};
const start = (phoneKey = 'phone-a', more = {}, status) => post('start', { phoneKey, ...more }, status);
const answer = (paperId, answerGiven, more = {}, status) =>
  post('answer', { phoneKey: 'phone-a', paperId, answerGiven, timeTakenMs: 1000, ...more }, status);
const rows = async () =>
  (
    await query(
      `SELECT ans.answer_given::float AS given, ans.is_correct, ans.time_taken_ms FROM competition_answers ans
         JOIN competition_papers p ON p.id = ans.competition_paper_id
         JOIN registrations r ON r.id = p.registration_id
        WHERE r.competition_id = $1 ORDER BY p.position`,
      [examId],
    )
  ).rows;

test('sitting an exam', { skip }, async (t) => {
  let ids;

  await t.test('start gives the Level, the seconds left and the questions without answers', async () => {
    const paper = await start();
    assert.deepEqual(paper.test, { level: 2, secondsLeft: 1800 });
    assert.equal(paper.questions.length, 3);
    ids = paper.questions.map((q) => q.id);
    assert.deepEqual(paper.questions[0], {
      id: ids[0],
      position: 1,
      type: 'add_sub',
      numbers: [4, 5],
      answerGiven: null,
      skipped: false,
    });
    const list = await request(app).get('/api/student/competitions').set('Authorization', `Bearer ${token}`);
    assert.equal(list.body.competitions[0].started, true);
  });

  await t.test('a Skipped question can be answered; an answer stays as it is', async () => {
    await answer(ids[0], null);
    assert.equal((await start()).questions[0].skipped, true);
    await answer(ids[0], 9);
    await answer(ids[0], 9); // the phone sends it again
    assert.equal(await answer(ids[0], 8, {}, 409), 'ALREADY_ANSWERED');
    assert.equal(await answer(ids[0], null, {}, 409), 'ALREADY_ANSWERED');
    assert.deepEqual(await rows(), [{ given: 9, is_correct: true, time_taken_ms: 2000 }]);
    assert.equal(await answer(ids[1], 'abc', {}, 400), 'INVALID');
    assert.equal(await answer(ids[1], undefined, {}, 400), 'INVALID');
    assert.equal(await answer(ids[1], 1e12, {}, 400), 'INVALID');
  });

  await t.test('the last phone to open it holds it', async () => {
    await start('phone-b');
    assert.equal(await answer(ids[1], 9, {}, 409), 'TEST_MOVED');
    assert.equal(await start('phone-a', { takeOver: false }, 409), 'TEST_MOVED');
    assert.equal(await post('submit', { phoneKey: 'phone-a' }, 409), 'TEST_MOVED');
    assert.equal(await post('submit', {}, 400), 'REQUIRED');
    await start('phone-a');
    await answer(ids[1], 9);
  });

  await t.test('nothing counts once the time is up, however early it was given', async () => {
    setClock('10:29:59');
    assert.equal((await start('phone-a', { takeOver: false })).test.secondsLeft, 1);
    setClock('10:30:00');
    assert.equal(await answer(ids[2], 9, { secondsLeft: 900 }, 409), 'SUBMITTED');
    assert.equal(await start('phone-a', {}, 409), 'SUBMITTED');
    assert.equal((await rows()).length, 2);
    // The first phone hears that its answers are lost, also when it is over.
    assert.equal(await answer(ids[2], 9, { phoneKey: 'phone-b' }, 409), 'TEST_MOVED');
    // Any phone may ask again how it ended.
    assert.deepEqual(await post('submit', { phoneKey: 'phone-b' }), {
      ok: true,
      status: 'auto_submitted',
      timeUp: true,
    });
  });
});
