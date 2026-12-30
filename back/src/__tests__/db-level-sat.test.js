// AOS26: the Level of the paper a student sat (D-83, card 17), for Attempts from
// before migration 018, which didn't keep it. Every page gives the same Level and
// the same marks. On a REAL Postgres.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { skip, testWorld } from './helpers/world.js';

let world;
let owner;
let academy;
let assessmentId;

const daysAgo = (days) => new Date(Date.now() - days * 864e5).toISOString();

before(async () => {
  if (skip) return;
  world = await testWorld('SAT');
  owner = await world.owner();
  academy = await world.academy();
  assessmentId = Number(
    await world.insert('assessments', {
      academy_id: academy,
      public_code: `SAT${Math.random()}`,
      name: 'Old weekly test',
      levels: '{1,2,3}',
      time_limit_minutes: 30,
      question_counts: '{"add_sub": 1}',
      status: 'closed',
      sent_at: daysAgo(20),
      ends_at: daysAgo(19),
      closed_at: daysAgo(19),
    }),
  );
  // Papers of different lengths, so a wrong Level gives wrong marks: 1, 2 and 3 sums.
  for (const level of [1, 2, 3]) {
    for (let position = 1; position <= level; position += 1) {
      await world.insert('assessment_questions', {
        assessment_id: assessmentId,
        level,
        position,
        type: 'add_sub',
        numbers: '{1,2}',
        answer: 3,
      });
    }
  }
});

after(async () => world?.close());

/** A student at `level` now who took the test 20 days ago, and was moved on these days. */
async function oldAttempt(level, moves) {
  const studentId = await world.student(academy, { level });
  await world.insert('attempts', {
    assessment_id: assessmentId,
    student_id: studentId,
    academy_id: academy,
    level: null,
    status: 'submitted',
    started_at: daysAgo(20.01),
    submitted_at: daysAgo(20),
    score: 1,
    time_taken_seconds: 60,
  });
  for (const [day, from, to] of moves) {
    await world.insert('promotions', {
      student_id: studentId,
      academy_id: academy,
      from_level: from,
      to_level: to,
      created_at: daysAgo(day),
    });
  }
  return studentId;
}

test('an old Attempt has the same Level and marks on every page', { skip }, async () => {
  const cases = [
    { why: 'never moved', id: await oldAttempt(2, []), sat: 2 },
    { why: 'moved up after the test', id: await oldAttempt(2, [[10, 1, 2]]), sat: 1 },
    {
      why: 'moved before and after',
      id: await oldAttempt(3, [
        [30, 1, 2],
        [10, 2, 3],
      ]),
      sat: 2,
    },
  ];
  const asOwner = world.asOwner(owner);
  const asAcademy = world.asAcademy(academy);

  const ownerPage = await asOwner.get(`/academies/${academy}/assessments/${assessmentId}`);
  assert.equal(ownerPage.status, 200, JSON.stringify(ownerPage.body));
  const results = await asAcademy.get(`/assessments/${assessmentId}/results`);
  assert.equal(results.status, 200, JSON.stringify(results.body));

  for (const { why, id, sat } of cases) {
    const expected = [sat, sat]; // the Level, and as many sums on its paper

    const onOwner = ownerPage.body.students.find((s) => s.id === id);
    assert.deepEqual([onOwner.level, onOwner.outOf], expected, `${why}: Owner's results`);

    const group = results.body.levels.find((l) => l.rows.some((r) => r.studentId === id));
    assert.deepEqual([group.level, group.outOf], expected, `${why}: Academy's results`);

    const page = await asAcademy.get(`/students/${id}`);
    assert.equal(page.status, 200, JSON.stringify(page.body));
    const [mark] = page.body.results;
    assert.deepEqual([mark.level, mark.outOf], expected, `${why}: Academy's student page`);

    const portfolio = await asOwner.get(`/students/${id}`);
    assert.equal(portfolio.status, 200, JSON.stringify(portfolio.body));
    const [taken] = portfolio.body.results;
    assert.deepEqual([taken.level, taken.outOf], expected, `${why}: Owner's student page`);
    assert.equal('levels' in taken, false, 'not every level the test was sent to');
  }

  const home = await asAcademy.get('/home/activity');
  assert.equal(home.status, 200, JSON.stringify(home.body));
  assert.deepEqual(
    home.body.activity.lastTest.levels.map((l) => [l.level, l.took]),
    [
      [1, 1],
      [2, 2],
    ],
    'Home',
  );
});
