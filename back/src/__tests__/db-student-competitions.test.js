// AOS26: a student sees their own Competitions and exam times (student app
// #23), on a REAL Postgres, called the way the app calls it (seam 1).
// The clock is set by hand, so the tests work at any hour.
// Skipped unless AOS26_DB_TEST=1 (npm run test:db uses in-memory PGlite).

import { test, before, after, mock } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';

const skip = process.env.AOS26_DB_TEST !== '1' && 'set AOS26_DB_TEST=1 and DATABASE_URL to run';
const stamp = (Date.now() % 1_000_000) + 231;
// Far ahead, so nothing else in the database is touched.
const at = (hhmm, day = '2032-01-20') => new Date(`${day}T${hhmm}:00+05:30`);
const setClock = (...when) => mock.timers.setTime(at(...when).getTime());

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

before(async () => {
  if (skip) return;
  ({ query, pool } = await import('../config/db.js'));
  const { createApp } = await import('../app.js');
  ({ signToken } = await import('../middlewares/auth.js'));
  ({ examDetailsMessage } = await import('../services/competition.messages.js'));
  ({ sendFamilyMessages } = await import('../services/familyMessage.service.js'));
  const { config } = await import('../config/env.js');
  config.fcm.serviceAccount = ''; // inbox only, no push
  app = createApp();
  for (let i = 0; i < 2; i += 1) {
    await query(`INSERT INTO questions (level, type, numbers, answer) VALUES (2, 'add_sub', '{4,5}', 9)`);
  }
  academyId = await one(
    `INSERT INTO academies (name, owner_name, phone, email, status)
     VALUES ('Sri Abacus Academy', 'Sri', $1, $2, 'active') RETURNING id`,
    [`5${String(stamp).padStart(9, '2')}`, `studentcomps${stamp}@test.local`],
  );
  const add = (name) =>
    one(
      `INSERT INTO students (academy_id, name, level, roll_no, status) VALUES ($1, $2, 2, $3, 'active') RETURNING id`,
      [academyId, name, `SC${stamp}${name}`],
    );
  anu = await add('Anu');
  ravi = await add('Ravi');
  mock.timers.enable({ apis: ['Date'], now: at('09:00', '2032-01-10') });
});

after(async () => {
  mock.timers.reset();
  await pool?.end();
});

/** A Competition with 2 questions in 30 minutes, from 10:00 to 12:00. */
const makeCompetition = (name, day = '2032-01-20') =>
  one(
    `INSERT INTO competitions (public_code, name, exam_opens_at, exam_closes_at, time_limit_minutes, seats,
                               question_count, status)
     VALUES ($1, $2, $3, $4, 30, 100, 2, 'registration_open') RETURNING id`,
    [`SC${stamp}${name}`, name, at('10:00', day), at('12:00', day)],
  );
const enter = (competitionId, studentId, { slot = 10, paid = true } = {}) =>
  one(
    `INSERT INTO registrations (competition_id, student_id, academy_id, level, slot, paid)
     VALUES ($1, $2, $3, 1, $4, $5) RETURNING id`,
    [competitionId, studentId, academyId, slot, paid],
  );

const call = async (studentId, method, path, status = 200) => {
  // sub is something else on purpose: the student comes from studentId.
  const token = signToken({ sub: `login-of-${studentId}`, role: 'student', academyId, studentId }, null);
  const res = await request(app)
    [method](`/api/student${path}`)
    .set('Authorization', `Bearer ${token}`)
    .send(method === 'post' ? { phoneKey: 'phone-a' } : {});
  assert.equal(res.status, status, JSON.stringify(res.body));
  return res.body;
};
const listOf = async (studentId) => (await call(studentId, 'get', '/competitions')).competitions;

test('only their own paid entries, from the login token', { skip }, async () => {
  const mine = await makeCompetition('State Open');
  await enter(mine, anu);
  await enter(mine, ravi, { slot: 11 });
  await enter(await makeCompetition('Not paid'), anu, { paid: false });

  assert.deepEqual(await listOf(anu), [
    {
      id: mine,
      name: 'State Open',
      state: 'coming',
      opensAt: at('10:00').toISOString(),
      closesAt: at('11:00').toISOString(),
      startBy: at('10:30').toISOString(),
      secondsToChange: 10 * 86400 + 3600,
      fullTime: true,
      started: false,
      questionCount: 2,
      minutes: 30,
      levelName: 'Level 2', // the Level now, until the paper is drawn
      result: null,
    },
  ]);
  const [ravis] = await listOf(ravi);
  assert.equal(ravis.opensAt, at('11:00').toISOString());
});

test('coming, open, handed in and Absent, by the server clock', { skip }, async () => {
  const day = '2032-02-20';
  const id = await makeCompetition('Clock Cup', day);
  await enter(id, anu);
  await enter(id, ravi);
  const stateOf = async (studentId) => {
    const c = (await listOf(studentId)).find((x) => x.id === id);
    return [c.state, c.secondsToChange, c.fullTime];
  };

  setClock('09:59', day);
  assert.deepEqual(await stateOf(anu), ['coming', 60, true]);
  setClock('10:00', day);
  assert.deepEqual(await stateOf(anu), ['open', 1800, true]);
  await call(anu, 'post', `/competitions/${id}/start`);
  setClock('10:20', day);
  // Started: it changes when their own time is up.
  assert.deepEqual(await stateOf(anu), ['open', 600, false]);
  setClock('10:30', day);
  assert.deepEqual(await stateOf(anu), ['handed_in', null, false]);
  assert.deepEqual(await stateOf(ravi), ['open', 1800, false]);
  setClock('11:00', day);
  assert.deepEqual(await stateOf(ravi), ['absent', null, false]);

  // Marked at 12:00, but nothing says so before Markitech releases them.
  setClock('12:00', day);
  assert.deepEqual(await stateOf(anu), ['handed_in', null, false]);
  await query(`UPDATE competitions SET status = 'results_released' WHERE id = $1`, [id]);
  assert.deepEqual(await stateOf(anu), ['results_out', null, false]);
  assert.deepEqual(await stateOf(ravi), ['absent', null, false]);
});

test('two exams on one day: by the student’s own Slot', { skip }, async () => {
  const day = '2032-05-20';
  const early = await makeCompetition('Early', day);
  const late = await makeCompetition('Late', day);
  await enter(early, anu, { slot: 11 });
  await enter(late, anu, { slot: 10 });
  assert.deepEqual(
    (await listOf(anu)).slice(0, 2).map((c) => c.id),
    [early, late],
  );
});

test('another student can’t open an exam that isn’t theirs', { skip }, async () => {
  const day = '2032-03-20';
  const id = await makeCompetition('Ravi only', day);
  await enter(id, ravi);
  setClock('10:05', day);
  await call(anu, 'post', `/competitions/${id}/start`, 404);
  await call(ravi, 'post', `/competitions/${id}/start`);
});

test('an exam-details message names its Competition', { skip }, async () => {
  const day = '2032-04-20';
  const id = await makeCompetition('Message Cup', day);
  const registration = await enter(id, anu);
  const comp = (await query(`SELECT * FROM competitions WHERE id = $1`, [id])).rows[0];
  const entry = {
    id: registration,
    student_id: anu,
    academy_id: academyId,
    student_name: 'Anu',
    slot: 10,
  };
  await sendFamilyMessages([examDetailsMessage(comp, entry)]);
  const messageFor = async () => (await call(anu, 'get', '/messages')).messages[0];
  assert.deepEqual([(await messageFor()).kind, (await messageFor()).competitionId], ['competition', id]);
  // Taken out of the Competition: there is nothing left to open.
  await query(`DELETE FROM registrations WHERE id = $1`, [registration]);
  assert.equal((await messageFor()).competitionId, null);
});
