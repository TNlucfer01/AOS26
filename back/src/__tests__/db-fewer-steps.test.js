// AOS26: what was added so that everyone has less to press (D-102 to D-108), on a REAL
// Postgres, through the routes (seam 1) and the clocks.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { skip, testWorld } from './helpers/world.js';

let world;
let ownerId;
let owner;
const ok = (res, status = 200) => {
  assert.equal(res.status, status, JSON.stringify(res.body));
  return res.body;
};
const only = async (sql, ...params) => (await world.query(sql, params)).rows;

before(async () => {
  if (skip) return;
  world = await testWorld('FEW');
  ownerId = await world.owner();
  owner = world.asOwner(ownerId);
});
after(async () => world?.close());

// ---- the Owner -----------------------------------------------------------------

test("the Dashboard's list counts what its pages show", { skip }, async () => {
  const count = async (kind) =>
    ok(await owner.get('/dashboard/needs-you')).items.find((i) => i.kind === kind)?.count ?? 0;
  const [students, plans] = [await count('students'), await count('plans')];
  const running = await world.academy({ plan_ends_at: new Date(Date.now() + 3 * 864e5).toISOString() });
  const ended = await world.academy({ plan_ends_at: new Date(Date.now() - 864e5).toISOString() });
  await world.student(running, { status: 'waiting_approval' });
  await world.student(ended, { status: 'waiting_approval' }); // can't be approved now
  assert.equal(await count('students'), students + 1);
  assert.equal(await count('plans'), plans + 1);
});

test('the morning email goes to an Owner once a day', { skip }, async () => {
  const { sendMorningEmail } = await import('../services/owner.today.js');
  const { sendMessage } = await import('../services/messaging.service.js');
  const mine = (await only(`SELECT email FROM owners WHERE id = $1`, ownerId))[0].email;
  const got = () => world.messages.email.sent.filter((m) => m.to === mine);
  await world.student(await world.academy(), { status: 'waiting_approval' });
  // Days far ahead: the real reminder check never sends for them.
  const india = (day, time) => new Date(`2038-02-0${day}T${time}:00+05:30`);

  await sendMorningEmail(sendMessage, india(1, '07:10'));
  await sendMorningEmail(sendMessage, india(1, '08:10'));
  assert.equal(got().length, 1);
  assert.match(got()[0].text, /for approval/);
  await sendMorningEmail(sendMessage, india(2, '07:10'));
  assert.equal(got().length, 2, 'the next day again');
});

test('results: the time is set while making the competition, and it goes out then', { skip }, async () => {
  const day = new Date(Date.now() + 3 * 864e5 + 5.5 * 3600e3).toISOString().slice(0, 10);
  const body = {
    name: `Early ${world.stamp}`,
    questionCount: 1,
    examDay: day,
    fromHour: 10,
    toHour: 12,
    timeLimitMinutes: 30,
    seats: 5,
    feePerStudentPaise: 0,
  };
  const at = new Date(`${day}T18:00:00+05:30`).toISOString();
  const tooSoon = await owner.post('/competitions', { ...body, resultsReleaseAt: `${day}T12:00:00+05:30` });
  assert.equal(tooSoon.body.error?.field, 'resultsReleaseAt');

  const made = ok(await owner.post('/competitions', { ...body, resultsReleaseAt: at }), 201).competition;
  assert.equal(made.resultsReleaseAt, at);
  const edit = async (change) =>
    ok(await owner.put(`/competitions/${made.id}`, { ...body, ...change })).competition.resultsReleaseAt;
  assert.equal(await edit({}), at, 'an older website does not send it');
  assert.equal(await edit({ toHour: 19 }), null, 'the exam now ends after it');
  assert.equal(await edit({ resultsReleaseAt: at }), at);
  assert.equal(await edit({ resultsReleaseAt: null }), null, 'the Owner decides after the exam');

  await edit({ resultsReleaseAt: at });
  await world.query(`UPDATE competitions SET status = 'marked', marked_at = now() WHERE id = $1`, [made.id]);
  const { tickCompetitions } = await import('../services/competition.lifecycle.js');
  const status = async () => (await only(`SELECT status FROM competitions WHERE id = $1`, made.id))[0].status;
  await tickCompetitions(new Date(new Date(at).getTime() - 1));
  assert.equal(await status(), 'marked');
  await tickCompetitions(new Date(at));
  assert.equal(await status(), 'results_released');
});

test('the Owner moves students of any academy to another exam time', { skip }, async () => {
  const competitionId = await world.competition(ownerId);
  const enter = async (paid) => {
    const academyId = await world.academy();
    const studentId = await world.student(academyId);
    const id = await world.insert('registrations', {
      competition_id: competitionId,
      academy_id: academyId,
      student_id: studentId,
      slot: 10,
      level: 2,
      paid,
    });
    return { id: Number(id), studentId };
  };
  const [paid, unpaid] = [await enter(true), await enter(false)];
  const ids = [paid.id, unpaid.id];
  const move = (registrationIds, slot) =>
    owner.put(`/competitions/${competitionId}/registrations`, { registrationIds, slot });

  assert.equal((await move(ids, 23)).status, 400, 'not a time of this competition');
  assert.equal((await move([], 11)).status, 400);
  assert.deepEqual(ok(await move(ids, 11)), { moved: 2, slot: 11 });
  const slots = await only(`SELECT slot FROM registrations WHERE id = ANY($1)`, ids);
  assert.deepEqual(
    slots.map((r) => r.slot),
    [11, 11],
  );
  const told = await only(
    `SELECT student_id FROM notification_logs WHERE competition_id = $1 AND trigger = 'competition_exam_details'`,
    competitionId,
  );
  assert.deepEqual(
    told.map((r) => Number(r.student_id)),
    [paid.studentId],
    'only the paid family knew a time',
  );

  await world.query(`UPDATE competitions SET status = 'exam_live' WHERE id = $1`, [competitionId]);
  const closed = await move(ids, 10);
  assert.equal(closed.status, 409);
  const { actions } = ok(await owner.get(`/competitions/${competitionId}`)).competition;
  assert.equal(closed.body.error.message, actions.move.reason, 'the button says the same');
});

// ---- the Academy and the family --------------------------------------------------

const DAY = '2038-03-10';
const at = (time, day = DAY) => new Date(`${day}T${time}:00+05:30`);

/** A test that ended at 8 pm on DAY, with one Attempt for each of `attempts`. */
async function endedTest(academyId, attempts) {
  const id = await world.insert('assessments', {
    academy_id: academyId,
    public_code: `${world.stamp}T${academyId}`,
    name: 'Weekly 14',
    levels: '{2}',
    time_limit_minutes: 10,
    question_counts: '{"add_sub": 2}',
    status: 'closed',
    sent_at: at('08:00'),
    ends_at: at('20:00'),
    closed_at: at('20:00'),
  });
  for (const position of [1, 2]) {
    await world.insert('assessment_questions', {
      assessment_id: id,
      level: 2,
      position,
      type: 'add_sub',
      numbers: [1, 2],
      answer: 3,
    });
  }
  const students = [];
  for (const attempt of attempts) {
    const studentId = await world.student(academyId);
    students.push(studentId);
    await world.insert('attempts', {
      assessment_id: id,
      student_id: studentId,
      academy_id: academyId,
      level: 2,
      ...attempt,
    });
  }
  return { id: Number(id), students };
}

const handedIn = (score, status = 'submitted', time = '19:30') => ({
  status,
  score,
  started_at: at('19:25'),
  submitted_at: at(time),
});

test('one alert when a test has ended, once nobody is inside', { skip }, async () => {
  const { sendEndedAlerts } = await import('../services/assessment.ended.js');
  const { memoryTransport, useTransports } = await import('../services/transport.js');
  const academyId = await world.academy({ plan_ends_at: at('10:00', '2038-06-01') });
  const phone = `ended-${world.stamp}`;
  ok(await world.asAcademy(academyId).put('/phone', { token: phone }));
  const { id, students } = await endedTest(academyId, [
    handedIn(2),
    { status: 'started', started_at: at('19:55') },
    { status: 'assigned' },
  ]);
  const alerts = memoryTransport();
  useTransports({ phone_alert: alerts });
  const mine = () => alerts.sent.filter((m) => m.tokens?.includes(phone));
  try {
    await sendEndedAlerts(at('20:03'));
    assert.equal(mine().length, 0, 'one student is still inside');
    await world.query(
      `UPDATE attempts SET status = 'auto_submitted', score = 0, submitted_at = $3
        WHERE assessment_id = $1 AND student_id = $2`,
      [id, students[1], at('20:05')],
    );
    await sendEndedAlerts(at('20:06'));
    await sendEndedAlerts(at('20:07'));
    assert.equal(mine().length, 1, 'once');
    assert.equal(mine()[0].subject, 'Weekly 14 has ended');
    assert.match(mine()[0].text, /^2 of 3 finished/);
    assert.deepEqual(mine()[0].data, { page: 'assessment', assessmentId: String(id) });
  } finally {
    useTransports({ phone_alert: memoryTransport({ ready: false }) });
  }
});

test('right answers ready: once, and only when a sum was not right', { skip }, async () => {
  const { sendAnswersReady } = await import('../services/assessment.ended.js');
  const academyId = await world.academy({ plan_ends_at: at('10:00', '2038-06-01') });
  const { id, students } = await endedTest(academyId, [
    handedIn(1),
    handedIn(2), // all right: nothing to look at
    handedIn(0, 'auto_submitted', '20:05'),
    { status: 'assigned' }, // never took it
  ]);
  const told = () =>
    world.messages.in_app.sent.filter((m) => students.includes(Number(m.studentId))).map((m) => m.studentId);

  await sendAnswersReady(at('20:10'));
  assert.deepEqual(told(), [], 'a Late answer may still come');
  await sendAnswersReady(at('20:16'));
  await sendAnswersReady(at('20:17'));
  assert.deepEqual(told().map(Number).sort(), [students[0], students[2]].sort());

  // The tests' in-app transport only remembers; the real one fills the inbox.
  const { inboxStore } = await import('../models/inbox.model.js');
  const [log] = await only(
    `SELECT id FROM notification_logs WHERE trigger = 'answers_ready' AND student_id = $1`,
    students[0],
  );
  await inboxStore.add({ logId: log.id, studentId: students[0], academyId });
  const { messages } = ok(await world.asStudent(academyId, students[0]).get('/messages'));
  assert.deepEqual(
    [messages[0].kind, messages[0].title],
    ['answers', 'Weekly 14: the right answers are ready'],
  );
  const [attempt] = await only(
    `SELECT id FROM attempts WHERE assessment_id = $1 AND student_id = $2`,
    id,
    students[0],
  );
  assert.equal(messages[0].testId, Number(attempt.id), 'the app opens the sums from it');
});

test('the link in the login message logs in, until there is a newer login', { skip }, async () => {
  const { studentLoginLink } = await import('../services/login.link.js');
  const request = (await import('supertest')).default;
  const academyId = await world.academy();
  const studentId = await world.student(academyId, { password_hash: 'first-hash' });
  const { key } = studentLoginLink(studentId, 'first-hash');
  const press = (body) => request(world.app).post('/api/student/auth/link').send(body);

  const { token, student } = ok(await press({ key }));
  assert.equal(student.id, studentId);
  const me = await request(world.app).get('/api/student/auth/me').set('Authorization', `Bearer ${token}`);
  assert.equal(ok(me).student.id, studentId);

  await world.query(`UPDATE students SET status = 'archived', archived_at = now() WHERE id = $1`, [
    studentId,
  ]);
  assert.equal((await press({ key })).body.error.code, 'STUDENT_ARCHIVED');
  await world.query(
    `UPDATE students SET status = 'active', archived_at = NULL, password_hash = 'second' WHERE id = $1`,
    [studentId],
  );
  const old = await press({ key });
  assert.deepEqual([old.status, old.body.error.code], [401, 'LOGIN_LINK_ENDED']);
  assert.equal((await press({})).status, 401);
});
