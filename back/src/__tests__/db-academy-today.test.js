// AOS26: the Academy app's Home for today, the exam day list and Strong and weak
// sums, and the Student app's month (D-95), on a REAL Postgres through the apps'
// own routes (seam 1).

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { skip, testWorld } from './helpers/world.js';
import { indiaDay, istHourToDate } from '../utils/indiaTime.js';

const daysAgo = (days) => new Date(Date.now() - days * 864e5).toISOString();
let world;
let academyId;
let otherId;
let anu;
let ravi;

const get = async (api, path) => {
  const res = await api.get(path);
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return res.body;
};

let made = 0;
/** One Assessment with an add sum and a multiply sum. marks: { studentId: [right?, right?] | null (missed) } */
async function assessment(name, days, marks, columns = {}) {
  const id = Number(
    await world.insert('assessments', {
      academy_id: academyId,
      public_code: `${world.stamp}T${(made += 1)}`,
      name,
      levels: '{2}',
      time_limit_minutes: 10,
      question_counts: '{"add_sub": 1, "multiply": 1}',
      status: 'closed',
      sent_at: daysAgo(days + 1),
      ends_at: daysAgo(days),
      closed_at: daysAgo(days),
      ...columns,
    }),
  );
  const questions = [];
  for (const [i, type] of ['add_sub', 'multiply'].entries()) {
    questions.push(
      await world.insert('assessment_questions', {
        assessment_id: id,
        level: 2,
        position: i + 1,
        type,
        numbers: [2, 2],
        answer: 4,
      }),
    );
  }
  for (const [studentId, right] of Object.entries(marks)) {
    const attemptId = await world.insert('attempts', {
      assessment_id: id,
      student_id: studentId,
      academy_id: academyId,
      level: 2,
      ...(right
        ? {
            status: 'submitted',
            started_at: daysAgo(days),
            submitted_at: daysAgo(days),
            score: right.filter(Boolean).length,
          }
        : { status: 'assigned' }),
    });
    for (const [i, ok] of (right ?? []).entries()) {
      await world.insert('answers', {
        attempt_id: attemptId,
        assessment_question_id: questions[i],
        answer_given: 1,
        is_correct: ok,
      });
    }
  }
  return id;
}

before(async () => {
  if (skip) return;
  world = await testWorld('TOD');
  academyId = await world.academy();
  otherId = await world.academy();
  anu = await world.student(academyId, { name: 'Anu' });
  ravi = await world.student(academyId, { name: 'Ravi' });
  // Four tests, oldest first: Anu fell from 100% to 50%, Ravi missed the last two.
  await assessment('One', 40, { [anu]: [true, true], [ravi]: [true, false] });
  await assessment('Two', 39, { [anu]: [true, true], [ravi]: [true, false] });
  await assessment('Three', 38, { [anu]: [true, false], [ravi]: null });
  await assessment('Four', 37, { [anu]: [true, false], [ravi]: null });
});
after(async () => world?.close());

test('Home names the students to check on, and nobody else sees them', { skip }, async () => {
  const { studentsToCheck } = (await get(world.asAcademy(academyId), '/home/today')).today;
  assert.equal(studentsToCheck.total, 2);
  assert.deepEqual(
    studentsToCheck.students.map((s) => [s.id, s.levelName, s.reason, s.reasonWords]),
    [
      [ravi, 'Level 2', 'missed', 'Missed the last 2 tests'],
      [anu, 'Level 2', 'fallen', 'Accuracy down from 100% to 50%'],
    ],
  );
  const other = (await get(world.asAcademy(otherId), '/home/today')).today;
  assert.deepEqual(other, { studentsToCheck: { total: 0, students: [] }, closingToday: [], examsToday: [] });
});

test('Home says which test ends today and how many still have to take it', { skip }, async (t) => {
  const { academyTodayStore } = await import('../models/academyToday.model.js');
  const ends = '2037-05-20T20:00:00+05:30';
  const id = await assessment(
    'Weekly 14',
    0,
    { [anu]: null },
    { status: 'sent', ends_at: ends, closed_at: null },
  );
  t.after(() =>
    world.query("UPDATE assessments SET status = 'closed', closed_at = $2 WHERE id = $1", [id, daysAgo(41)]),
  );
  const at = (moment) => academyTodayStore.closingToday(academyId, new Date(moment));
  assert.deepEqual(
    (await at('2037-05-20T09:00:00+05:30')).map((r) => [r.name, r.not_taken]),
    [['Weekly 14', 1]],
  );
  assert.deepEqual(await at('2037-05-19T23:00:00+05:30'), []); // tomorrow
  assert.deepEqual(await at('2037-05-20T20:01:00+05:30'), []); // over
});

test('Strong and weak sums, over the latest tests', { skip }, async () => {
  const { sums } = await get(world.asAcademy(academyId), `/students/${anu}/sums`);
  assert.equal(sums.tests, 4);
  assert.deepEqual(
    sums.types.map((t) => [t.type, t.right, t.total, t.percent]),
    [
      ['add_sub', 4, 4, 100],
      ['multiply', 2, 4, 50],
    ],
  );
  assert.equal((await world.asAcademy(otherId).get(`/students/${anu}/sums`)).status, 404);
});

test('the exam day list, slot by slot, while the exam is on', { skip }, async () => {
  const ownerId = await world.owner();
  const competitionId = await world.competition(ownerId);
  for (const [studentId, paid] of [
    [anu, true],
    [ravi, false],
  ]) {
    await world.insert('registrations', {
      competition_id: competitionId,
      student_id: studentId,
      academy_id: academyId,
      level: 2,
      slot: 10,
      paid,
    });
  }
  const list = () => get(world.asAcademy(academyId), `/competitions/${competitionId}/exam-day`);
  assert.deepEqual((await list()).examDay, { live: false, slots: [] });

  // On since the start of today: an exam opens and closes on one day in India.
  const today = indiaDay(new Date());
  const lastSlot = 22;
  await world.query(
    "UPDATE competitions SET status = 'exam_live', exam_opens_at = $2, exam_closes_at = $3 WHERE id = $1",
    [competitionId, istHourToDate(today, 0), new Date(istHourToDate(today, lastSlot).getTime() + 3600e3)],
  );
  await world.query('UPDATE registrations SET slot = $2 WHERE competition_id = $1', [
    competitionId,
    lastSlot,
  ]);
  const { examDay } = await list();
  assert.equal(examDay.live, true);
  assert.deepEqual(
    examDay.slots.map((s) => [s.slotLabel, s.students.map((x) => x.name)]),
    [['22:00–23:00', ['Anu']]], // Ravi has not paid
  );
  const [student] = examDay.slots[0].students;
  // Which one depends on the time this runs; academy-today.test.js has the rule.
  assert.ok(['waiting', 'not_started', 'absent'].includes(student.status));
  assert.match(student.parentPhone, /^9\d{9}$/);
  await world.query("UPDATE competitions SET status = 'marked' WHERE id = $1", [competitionId]);
});

test("the student's month counts this month's tests only", { skip }, async () => {
  const student = world.asStudent(academyId, anu);
  const before = (await get(student, '/month')).month;
  await assessment('Five', 0, { [anu]: [true, true] });
  const { month } = await get(student, '/month');
  assert.equal(month.taken, before.taken + 1);
  assert.equal(month.averagePercent, 100);
  assert.equal(month.bestYet, null); // 100% before too
});
