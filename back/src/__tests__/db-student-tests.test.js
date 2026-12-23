// AOS26: the Student app's Home and Tests tab (student app #6) on a REAL
// Postgres, called the way the app calls it (seam 1).
// Skipped unless AOS26_DB_TEST=1 (npm run test:db uses in-memory PGlite).

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';

const skip = process.env.AOS26_DB_TEST !== '1' && 'set AOS26_DB_TEST=1 and DATABASE_URL to run';
const stamp = (Date.now() % 1_000_000) + 61;

let app;
let query;
let pool;
let signToken;
let academyId;
let anu;
let ravi;

const one = async (sql, params) => Number((await query(sql, params)).rows[0].id);

/** A test the academy has sent, with [questions] on the Level 2 paper. */
async function sendTest(name, { questions = 2, minutes = 10, endsIn = '1 hour' } = {}) {
  const id = await one(
    `INSERT INTO assessments (academy_id, public_code, name, levels, time_limit_minutes, question_counts, status,
                              sent_at, ends_at)
     VALUES ($1, $2, $3, '{2}', $4, '{"add_sub": 2}', 'sent', now() - interval '1 day', now() + $5::interval)
     RETURNING id`,
    [academyId, `ST${stamp}${name}`, name, minutes, endsIn],
  );
  for (let position = 1; position <= questions; position += 1) {
    await query(
      `INSERT INTO assessment_questions (assessment_id, level, position, type, numbers, answer)
       VALUES ($1, 2, $2, 'add_sub', '{77,11}', 88)`,
      [id, position],
    );
  }
  return id;
}

const give = (assessmentId, studentId, status = 'assigned', startedAgo = null) =>
  one(
    `INSERT INTO attempts (assessment_id, student_id, academy_id, level, status, started_at)
     VALUES ($1, $2, $3, 2, $4, now() - $5::interval) RETURNING id`,
    [assessmentId, studentId, academyId, status, startedAgo],
  );

before(async () => {
  if (skip) return;
  ({ query, pool } = await import('../config/db.js'));
  const { createApp } = await import('../app.js');
  ({ signToken } = await import('../middlewares/auth.js'));
  app = createApp();
  academyId = await one(
    `INSERT INTO academies (name, owner_name, phone, email, status, plan_ends_at)
     VALUES ('Sri Abacus Academy', 'Sri', $1, $2, 'active', now() + interval '30 days') RETURNING id`,
    [`5${String(stamp).padStart(9, '4')}`, `studenttests${stamp}@test.local`],
  );
  const add = (name, roll) =>
    one(
      `INSERT INTO students (academy_id, name, level, roll_no, status) VALUES ($1, $2, 2, $3, 'active') RETURNING id`,
      [academyId, name, roll],
    );
  anu = await add('Anu Kumar', `ST${stamp}1`);
  ravi = await add('Ravi Kumar', `ST${stamp}2`);
});

after(async () => pool?.end());

const tests = (studentId) =>
  request(app)
    .get('/api/student/tests')
    .set(
      'Authorization',
      `Bearer ${signToken({ sub: String(studentId), role: 'student', academyId, studentId }, null)}`,
    );

test('a new student has no tests yet', { skip }, async () => {
  const res = await tests(anu);
  assert.equal(res.status, 200);
  assert.deepEqual([res.body.toTake, res.body.finished], [[], []]);
  assert.deepEqual([res.body.student.name, res.body.student.levelName], ['Anu Kumar', 'Level 2']);
});

test('Level history: every change, newest first, and only their own', { skip }, async () => {
  await query(`UPDATE students SET created_at = '2026-06-02T06:00:00Z' WHERE id = $1`, [ravi]);
  assert.deepEqual((await tests(ravi)).body.levels, [
    { level: 2, levelName: 'Level 2', since: '2026-06-02T06:00:00.000Z' },
  ]);
  const move = (id, from, to, at) =>
    query(
      `INSERT INTO promotions (student_id, academy_id, from_level, to_level, note, created_at)
       VALUES ($1, $2, $3, $4, 'Ready for it', $5)`,
      [id, academyId, from, to, at],
    );
  await move(ravi, 0, 1, '2026-08-10T06:00:00Z');
  await move(ravi, 1, 2, '2026-11-05T06:00:00Z');
  assert.deepEqual((await tests(ravi)).body.levels, [
    { level: 2, levelName: 'Level 2', since: '2026-11-05T06:00:00.000Z' },
    { level: 1, levelName: 'Level 1', since: '2026-08-10T06:00:00.000Z' },
    { level: 0, levelName: 'Pre-level', since: '2026-06-02T06:00:00.000Z' },
  ]);
  assert.equal((await tests(anu)).body.levels.length, 1);
});

test('to take, finished and Missed, with anything due handed in first', { skip }, async () => {
  const later = await sendTest('Holiday practice', { questions: 3, minutes: 8, endsIn: '3 days' });
  const soon = await sendTest('Weekly 15');
  const over = await sendTest('Monthly Nov', { endsIn: '-1 minute' });
  const timeUp = await sendTest('Weekly 14', { minutes: 10 });
  await give(later, anu);
  await give(soon, anu);
  await give(over, anu); // never started: Missed once the clock closes it
  const attempt = await give(timeUp, anu, 'started', '11 minutes');
  await query(
    `INSERT INTO answers (attempt_id, assessment_question_id, answer_given, is_correct)
     SELECT $1, id, 88, true FROM assessment_questions WHERE assessment_id = $2 AND position = 1`,
    [attempt, timeUp],
  );

  const { body } = await tests(anu);
  assert.deepEqual(
    body.toTake.map((t) => [t.name, t.questionCount, t.minutes, t.deadline]),
    [
      ['Weekly 15', 2, 10, null],
      ['Holiday practice', 3, 8, null],
    ],
  );
  assert.ok(new Date(body.toTake[0].endsAt) > new Date());
  const byName = Object.fromEntries(body.finished.map((t) => [t.name, t]));
  assert.deepEqual(Object.keys(byName).sort(), ['Monthly Nov', 'Weekly 14']);
  const { missed, score, outOf, timeTakenSeconds, levelName } = byName['Weekly 14'];
  assert.deepEqual([missed, score, outOf, timeTakenSeconds, levelName], [false, 1, 2, 600, 'Level 2']);
  assert.deepEqual([byName['Monthly Nov'].missed, byName['Monthly Nov'].score], [true, null]);
  assert.ok(byName['Monthly Nov'].endedAt);
});

test('no question, answer or rank is sent', { skip }, async () => {
  const { body } = await tests(anu);
  assert.deepEqual(Object.keys(body).sort(), ['finished', 'levels', 'limited', 'student', 'toTake']);
  // The exact fields, so a new one that gives something away fails here.
  for (const t of body.toTake) {
    assert.deepEqual(Object.keys(t).sort(), [
      'deadline',
      'endsAt',
      'id',
      'minutes',
      'name',
      'nextQuestion',
      'questionCount',
      'secondsLeft',
    ]);
  }
  for (const t of body.finished) {
    assert.deepEqual(Object.keys(t).sort(), [
      'endedAt',
      'id',
      'levelName',
      'missed',
      'name',
      'outOf',
      'score',
      'timeTakenSeconds',
    ]);
  }
  assert.ok(body.toTake.length && body.finished.length);
});

test('a test the student is inside stays in To take, even after it closed', { skip }, async () => {
  const id = await sendTest('Late start', { minutes: 30, endsIn: '-1 minute' });
  await give(id, ravi, 'started', '5 minutes');
  const { body } = await tests(ravi);
  assert.deepEqual(
    body.toTake.map((t) => t.name),
    ['Late start'],
  );
  assert.ok(new Date(body.toTake[0].deadline) > new Date());
});

test('a student never sees another student’s tests', { skip }, async () => {
  const { body } = await tests(ravi).query({ studentId: anu });
  assert.deepEqual(
    [...body.toTake, ...body.finished].map((t) => t.name),
    ['Late start'],
  );
});

test('a running test is first, with the time left and the next question', { skip }, async () => {
  const meena = await one(
    `INSERT INTO students (academy_id, name, level, roll_no, status) VALUES ($1, 'Meena', 2, $2, 'active') RETURNING id`,
    [academyId, `ST${stamp}3`],
  );
  await give(await sendTest('Ends first', { endsIn: '1 minute' }), meena);
  const running = await sendTest('Running', { questions: 3, minutes: 30 });
  const attempt = await give(running, meena, 'started', '5 minutes');
  const answer = (position, given) =>
    query(
      `INSERT INTO answers (attempt_id, assessment_question_id, answer_given, is_correct)
       SELECT $1, id, $4::int, $4::int = answer FROM assessment_questions WHERE assessment_id = $2 AND position = $3`,
      [attempt, running, position, given],
    );
  // An old Attempt has no level of its own: the student's level counts.
  await query(`UPDATE attempts SET level = NULL WHERE id = $1`, [attempt]);
  await answer(1, 88);
  await answer(2, null); // Skipped: Continue goes past it

  let { toTake } = (await tests(meena)).body;
  assert.deepEqual(
    toTake.map((t) => [t.name, t.nextQuestion]),
    [
      ['Running', 3],
      ['Ends first', null],
    ],
  );
  assert.equal(toTake[1].secondsLeft, null);
  const { secondsLeft } = toTake[0];
  assert.ok(secondsLeft > 24 * 60 && secondsLeft <= 25 * 60, `25 minutes left, not ${secondsLeft} seconds`);

  await answer(3, 88);
  ({ toTake } = (await tests(meena)).body);
  assert.equal(toTake[0].nextQuestion, null);
});
