// AOS26: a student takes a test (student app #7) on a REAL
// Postgres, called the way the app calls it (seam 1).
// Skipped unless AOS26_DB_TEST=1 (npm run test:db uses in-memory PGlite).

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';

const skip = process.env.AOS26_DB_TEST !== '1' && 'set AOS26_DB_TEST=1 and DATABASE_URL to run';
const stamp = (Date.now() % 1_000_000) + 97;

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
    [academyId, `TT${stamp}${name}`, name, minutes, endsIn],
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
    [`3${String(stamp).padStart(9, '4')}`, `taketest${stamp}@test.local`],
  );
  const add = (name, roll) =>
    one(
      `INSERT INTO students (academy_id, name, level, roll_no, status) VALUES ($1, $2, 2, $3, 'active') RETURNING id`,
      [academyId, name, roll],
    );
  anu = await add('Anu Kumar', `TT${stamp}1`);
  ravi = await add('Ravi Kumar', `TT${stamp}2`);
});

after(async () => pool?.end());

const call = (method, studentId, path, body) =>
  request(app)
    [method](`/api/student/tests/${path}`)
    .set(
      'Authorization',
      `Bearer ${signToken({ sub: String(studentId), role: 'student', academyId, studentId }, null)}`,
    )
    .send(body);
// Every test uses one phone, unless it says which.
const phoneKey = 'phone-1';
const start = (studentId, id, body) => call('post', studentId, `${id}/start`, { phoneKey, ...body });
const save = (studentId, id, questionId, answer, body) =>
  call('put', studentId, `${id}/answers/${questionId}`, { phoneKey, answer, timeTakenMs: 1500, ...body });
const handIn = (studentId, id, body) => call('post', studentId, `${id}/hand-in`, { phoneKey, ...body });
const code = (res) => [res.status, res.body.error?.code];

test(
  'start, answer, hand in: the marks come at once, with no right answer on the way',
  { skip },
  async () => {
    const id = await give(await sendTest('Weekly 15', { questions: 3 }), anu);
    const started = await start(anu, id);
    assert.equal(started.status, 200, JSON.stringify(started.body));
    assert.ok(started.body.test.secondsLeft > 595 && started.body.test.secondsLeft <= 600);
    assert.deepEqual([started.body.test.name, started.body.test.level], ['Weekly 15', 2]);
    const { questions } = started.body;
    assert.deepEqual(Object.keys(questions[0]).sort(), [
      'answerGiven',
      'id',
      'numbers',
      'position',
      'skipped',
      'type',
    ]);
    assert.deepEqual(questions[0].numbers, [77, 11]);

    // Right and wrong answers get the same reply.
    const right = await save(anu, id, questions[0].id, 88);
    const wrong = await save(anu, id, questions[1].id, 80);
    assert.deepEqual([right.status, right.body], [200, { ok: true }]);
    assert.deepEqual(wrong.body, right.body);

    const { marks } = (await handIn(anu, id)).body;
    assert.deepEqual(
      [marks.timeUp, marks.score, marks.outOf, marks.wrong, marks.skipped, marks.accuracyPercent],
      [false, 1, 3, 1, 1, 33.33],
    );
    assert.deepEqual((await handIn(anu, id)).body.marks, marks, 'handing in twice changes nothing');
    assert.deepEqual(code(await start(anu, id)), [409, 'ALREADY_HANDED_IN']);
    assert.deepEqual(code(await save(anu, id, questions[2].id, 88)), [409, 'ALREADY_HANDED_IN']);
  },
);

test('starting again gives the same Attempt, with the answers so far', { skip }, async () => {
  const id = await give(await sendTest('Again'), anu);
  const [a, b] = await Promise.all([start(anu, id), start(anu, id)]);
  assert.equal(a.body.test.deadline, b.body.test.deadline);
  await save(anu, id, a.body.questions[0].id, 5);
  const later = await start(anu, id);
  assert.equal(later.body.test.deadline, a.body.test.deadline);
  assert.deepEqual(
    later.body.questions.map((q) => q.answerGiven),
    [5, null],
  );
});

test('a given answer stays, and sending it again is fine', { skip }, async () => {
  const id = await give(await sendTest('Same'), anu);
  const q = (await start(anu, id)).body.questions[0].id;
  assert.equal((await save(anu, id, q, 80.5)).status, 200);
  assert.equal((await save(anu, id, q, 80.5)).status, 200);
  assert.deepEqual(code(await save(anu, id, q, 88)), [409, 'ALREADY_ANSWERED']);
  assert.equal((await handIn(anu, id)).body.marks.score, 0);
  assert.deepEqual(code(await save(anu, id, q, 'x')), [400, 'INVALID']);
});

test('Skip is saved, and only a Skipped question can be answered later', { skip }, async () => {
  const id = await give(await sendTest('Skip', { questions: 3 }), anu);
  const [q1, q2, q3] = (await start(anu, id)).body.questions.map((q) => q.id);
  assert.equal((await save(anu, id, q1, null)).status, 200);
  assert.equal((await save(anu, id, q1, null)).status, 200, 'skipping twice is fine');
  await save(anu, id, q2, null);
  await save(anu, id, q3, 80);
  assert.deepEqual(code(await save(anu, id, q3, null)), [409, 'ALREADY_ANSWERED'], 'answered stays answered');

  // Another phone, or the app opened again.
  const again = (await start(anu, id)).body.questions;
  assert.deepEqual(
    again.map((q) => [q.skipped, q.answerGiven]),
    [
      [true, null],
      [true, null],
      [false, 80],
    ],
  );

  assert.equal((await save(anu, id, q1, 88)).status, 200);
  assert.deepEqual(code(await save(anu, id, q1, 80)), [409, 'ALREADY_ANSWERED']);
  const spent = await query(
    `SELECT time_taken_ms FROM answers WHERE attempt_id = $1 AND assessment_question_id = $2`,
    [id, q1],
  );
  assert.equal(spent.rows[0].time_taken_ms, 3000, 'both visits count');
  const { marks } = (await handIn(anu, id)).body;
  assert.deepEqual([marks.score, marks.wrong, marks.skipped], [1, 1, 1]);
  // No answer at all is a mistake in the call, not a Skip.
  assert.deepEqual(code(await call('put', anu, `${id}/answers/${q2}`, { phoneKey })), [400, 'INVALID']);
});

test('started just before the end: the full minutes, then handed in', { skip }, async () => {
  const assessmentId = await sendTest('Near the end', { endsIn: '2 seconds' });
  const id = await give(assessmentId, anu);
  const started = await start(anu, id);
  assert.ok(started.body.test.secondsLeft > 595);
  await query(`UPDATE assessments SET ends_at = now() - interval '1 second' WHERE id = $1`, [assessmentId]);
  assert.equal((await save(anu, id, started.body.questions[0].id, 88)).status, 200);

  await query(`UPDATE attempts SET started_at = now() - interval '11 minutes' WHERE id = $1`, [id]);
  assert.deepEqual(code(await save(anu, id, started.body.questions[1].id, 88)), [409, 'ALREADY_HANDED_IN']);
  const { marks } = (await handIn(anu, id)).body;
  assert.deepEqual([marks.timeUp, marks.score, marks.skipped, marks.timeTakenSeconds], [true, 1, 1, 600]);
});

test('refused: after the end, before Start, and tests of another student', { skip }, async () => {
  const over = await give(await sendTest('Over', { endsIn: '-1 minute' }), anu);
  assert.deepEqual(code(await start(anu, over)), [409, 'TEST_ENDED']);

  const id = await give(await sendTest('Mine'), anu);
  assert.deepEqual(code(await handIn(anu, id)), [409, 'NOT_STARTED']);
  assert.deepEqual(code(await start(ravi, id)), [404, 'NOT_FOUND']);
  const mine = (await start(anu, id)).body.questions[0].id;
  assert.deepEqual(code(await save(ravi, id, mine, 88)), [404, 'NOT_FOUND']);
  assert.deepEqual(code(await handIn(ravi, id)), [404, 'NOT_FOUND']);

  // A question of another test.
  const other = await give(await sendTest('Other'), anu);
  await start(anu, other);
  assert.deepEqual(code(await save(anu, other, mine, 88)), [404, 'NOT_FOUND']);
});

test('Late answers: given in time counts up to 10 minutes after the end', { skip }, async () => {
  const id = await give(await sendTest('Late', { questions: 4 }), anu);
  const [q1, q2, q3, q4] = (await start(anu, id)).body.questions.map((q) => q.id);
  const late = (questionId, answer, secondsLeft) => save(anu, id, questionId, answer, { secondsLeft });
  const minutesLate = (minutes) =>
    query(`UPDATE attempts SET started_at = now() - make_interval(mins => $2) WHERE id = $1`, [
      id,
      10 + minutes,
    ]);
  const marks = async () => {
    const { score, skipped, accuracyPercent, timeUp } = (await handIn(anu, id)).body.marks;
    return [score, skipped, accuracyPercent, timeUp];
  };

  // The clock hasn't handed it in yet.
  await minutesLate(1);
  assert.equal((await late(q1, 88, 300)).status, 200);
  assert.deepEqual(await marks(), [1, 3, 25, true]);

  // Handed in already: the marks are worked out again.
  await minutesLate(9);
  assert.equal((await late(q2, 88, 120)).status, 200);
  assert.equal((await late(q2, 88, 120)).status, 200, 'sending it again is fine');
  assert.deepEqual(await marks(), [2, 2, 50, true]);
  const given = await query(
    `SELECT extract(epoch FROM a.answered_at - at.started_at)::int AS after
       FROM answers a JOIN attempts at ON at.id = a.attempt_id
      WHERE a.attempt_id = $1 AND a.assessment_question_id = $2`,
    [id, q2],
  );
  assert.equal(given.rows[0].after, 480, 'kept with the time it was given');

  assert.deepEqual(code(await late(q3, 88, 0)), [409, 'ALREADY_HANDED_IN'], 'given after the time ran out');
  assert.deepEqual(code(await save(anu, id, q3, 88)), [409, 'ALREADY_HANDED_IN'], 'no time given');
  await minutesLate(11);
  assert.deepEqual(code(await late(q4, 88, 120)), [409, 'ALREADY_HANDED_IN'], '11 minutes late');
  assert.deepEqual(await marks(), [2, 2, 50, true]);
});

test('no Late answers after the student handed in', { skip }, async () => {
  const id = await give(await sendTest('Pressed Hand in'), ravi);
  const [q1] = (await start(ravi, id)).body.questions.map((q) => q.id);
  await handIn(ravi, id);
  const res = await save(ravi, id, q1, 88, { secondsLeft: 500 });
  assert.deepEqual(code(res), [409, 'ALREADY_HANDED_IN']);
});

test('Hand in pressed in time without internet keeps its time', { skip }, async () => {
  const id = await give(await sendTest('Offline hand-in'), ravi);
  await start(ravi, id);
  await query(`UPDATE attempts SET started_at = now() - interval '12 minutes' WHERE id = $1`, [id]);
  // The clock handed it in meanwhile, with the full 10 minutes.
  assert.equal((await handIn(ravi, id)).body.marks.timeTakenSeconds, 600);

  const late = await handIn(ravi, id, { secondsLeft: 240 });
  assert.deepEqual([late.body.marks.timeUp, late.body.marks.timeTakenSeconds], [false, 360]);
  // Again, or with another time: the first one stays.
  const again = await handIn(ravi, id, { secondsLeft: 500 });
  assert.equal(again.body.marks.timeTakenSeconds, 360);
});

test('the phone that opened the test last holds it', { skip }, async () => {
  const id = await give(await sendTest('Two phones', { questions: 3 }), anu);
  const other = { phoneKey: 'phone-2' };
  const [q1, q2] = (await start(anu, id)).body.questions.map((q) => q.id);
  await save(anu, id, q1, 88);

  const moved = await start(anu, id, other);
  assert.equal(moved.status, 200, JSON.stringify(moved.body));
  assert.ok(moved.body.test.secondsLeft > 590);
  assert.deepEqual(
    moved.body.questions.map((q) => q.answerGiven),
    [88, null, null],
  );

  assert.deepEqual(code(await save(anu, id, q2, 88)), [409, 'TEST_MOVED']);
  assert.deepEqual(code(await handIn(anu, id)), [409, 'TEST_MOVED']);
  // The first phone only woke up: it must not take the test back.
  assert.deepEqual(code(await start(anu, id, { takeOver: false })), [409, 'TEST_MOVED']);
  assert.equal((await start(anu, id, { ...other, takeOver: false })).status, 200);

  // Opened again on the first phone: it moves back.
  assert.equal((await start(anu, id)).status, 200);
  assert.deepEqual(code(await save(anu, id, q2, 88, other)), [409, 'TEST_MOVED']);
  assert.equal((await save(anu, id, q2, 88)).status, 200);
  assert.equal((await handIn(anu, id)).body.marks.score, 2);
});

test('after the end, the other phone changes nothing but may see the marks', { skip }, async () => {
  const id = await give(await sendTest('Moved, then ended'), ravi);
  const [q1] = (await start(ravi, id)).body.questions.map((q) => q.id);
  await start(ravi, id, { phoneKey: 'phone-2' });
  await query(`UPDATE attempts SET started_at = now() - interval '11 minutes' WHERE id = $1`, [id]);
  // Given on the first phone in time, but the test had moved.
  assert.deepEqual(code(await save(ravi, id, q1, 88, { secondsLeft: 300 })), [409, 'TEST_MOVED']);
  const { marks } = (await handIn(ravi, id, { secondsLeft: 300 })).body;
  assert.deepEqual([marks.score, marks.timeUp, marks.timeTakenSeconds], [0, true, 600]);
});

test('answers sent together: Late ones count, and a bad one stops no other', { skip }, async () => {
  const send = (id, answers) => call('post', anu, `${id}/answers`, { phoneKey, answers });
  const id = await give(await sendTest('Together', { questions: 3 }), anu, 'assigned');
  const [q1, q2, q3] = (await start(anu, id)).body.questions.map((q) => q.id);
  assert.deepEqual(code(await send(id, undefined)), [400, 'INVALID']);
  assert.deepEqual(code(await send(id, [])), [400, 'INVALID']);
  assert.deepEqual(code(await send(id, Array(101).fill({ questionId: q1, answer: 88 }))), [400, 'INVALID']);

  // The time ran out 5 minutes ago, and the clock hands it in at the next request.
  await query(`UPDATE attempts SET started_at = now() - interval '15 minutes' WHERE id = $1`, [id]);
  const { status, body } = await send(id, [
    { questionId: q1, answer: 88, secondsLeft: 30 },
    { questionId: q2, answer: 'x', secondsLeft: 20 },
    null,
    { questionId: q2, answer: 88, secondsLeft: 10 },
    { questionId: q3, answer: 88, secondsLeft: 0 },
  ]);
  assert.equal(status, 200, JSON.stringify(body));
  assert.deepEqual(
    body.results.map((r) => (r.ok ? 'ok' : r.error.code)),
    ['ok', 'INVALID', 'INVALID', 'ok', 'ALREADY_HANDED_IN'],
  );
  assert.equal((await handIn(anu, id)).body.marks.score, 2);
});

test('a call without the phone key is refused', { skip }, async () => {
  const id = await give(await sendTest('No key'), ravi);
  assert.deepEqual(code(await call('post', ravi, `${id}/start`)), [400, 'REQUIRED']);
});
