// AOS26: one percent rule (D-99, review of 31 Dec 2026, card 12): the parent,
// the academy and the owner read the same number for the same tests, with one
// decimal and rounded down. Skipped unless AOS26_DB_TEST=1.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { skip, testWorld } from './helpers/world.js';

let world;
let academyId;
before(async () => {
  if (skip) return;
  world = await testWorld('PCT');
  academyId = await world.academy();
});
after(() => world?.close());

/** A finished Assessment with this accuracy (as saved, two decimals) for the student. */
async function took(studentId, name, accuracy) {
  const now = new Date();
  const id = await world.insert('assessments', {
    academy_id: academyId,
    public_code: `${world.stamp}${name}`,
    name,
    levels: '{2}',
    time_limit_minutes: 10,
    question_counts: '{"add_sub": 300}',
    status: 'closed',
    sent_at: now,
    ends_at: now,
    closed_at: now,
  });
  await world.insert('attempts', {
    assessment_id: id,
    student_id: studentId,
    academy_id: academyId,
    level: 2,
    status: 'submitted',
    started_at: now,
    submitted_at: now,
    score: Math.round(accuracy * 3),
    accuracy_percent: accuracy,
    time_taken_seconds: 60,
  });
  return id;
}

/** What every page says about this student: the average of their tests, and their last one. */
async function everyReader(studentId, assessmentId) {
  const api = world.asAcademy(academyId);
  const student = world.asStudent(academyId, studentId);
  const owner = world.asOwner(await world.owner());
  const body = async (call) => {
    const res = await call;
    assert.ok(res.status < 300, JSON.stringify(res.body));
    return res.body;
  };
  const { group } = await body(api.post('/groups', { name: `G${studentId}`, studentIds: [studentId] }));
  const page = await body(api.get(`/students/${studentId}`));
  const tests = await body(student.get('/tests'));
  const portfolio = await body(owner.get(`/students/${studentId}`));
  const results = await body(owner.get(`/academies/${academyId}/assessments/${assessmentId}`));
  const mine = (list, key = 'id') => list.find((x) => x[key] === studentId);
  return {
    averages: {
      month: (await body(student.get('/month'))).month.averagePercent,
      progress: tests.averagePercent,
      studentPage: page.averageAccuracyPercent,
      group: (await body(api.get(`/groups/${group.id}`))).group.averagePercent,
      home: mine((await body(api.get('/home/activity'))).activity.topStudents, 'studentId').averageAccuracy,
      promote: mine((await body(api.get('/promote'))).data).averageAccuracy,
    },
    last: {
      progress: tests.finished[0].accuracyPercent,
      studentPage: page.results.at(-1).accuracyPercent,
      portfolio: portfolio.results.at(-1).accuracyPercent,
      results: mine(results.students).accuracyPercent,
      level: results.levels[0].averageAccuracyPercent,
    },
  };
}
const all = (numbers, value) => Object.fromEntries(Object.keys(numbers).map((k) => [k, value]));

test('tests of 79.5% and 80% average 79.7% for every reader', { skip }, async () => {
  const anu = await world.student(academyId, { level: 2 });
  await took(anu, 'A1', 79.5);
  const { averages, last } = await everyReader(anu, await took(anu, 'A2', 80));
  assert.deepEqual(averages, all(averages, 79.7));
  assert.deepEqual(last, all(last, 80));
});

test('299 right of 300 is never 100%', { skip }, async () => {
  const ravi = await world.student(academyId, { level: 3 });
  const { averages, last } = await everyReader(ravi, await took(ravi, 'B1', 99.67));
  assert.deepEqual({ ...averages, ...last }, all({ ...averages, ...last }, 99.6));
});
