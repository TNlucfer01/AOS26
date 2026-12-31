// AOS26: after the server slept (its timers sleep too), the first page anybody
// opens closes the Assessments that ended meanwhile (review of 31 Dec 2026, card
// 14). Skipped unless AOS26_DB_TEST=1.

import { test, before, beforeEach, after, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { skip, testWorld } from './helpers/world.js';

let world;
let academyId;
let owner;
let academy;
let asleep = 0;
before(async () => {
  if (skip) return;
  world = await testWorld('SLP');
  academyId = await world.academy({ credits_total: 100, credits_used: 0 });
  owner = world.asOwner(await world.owner());
  academy = world.asAcademy(academyId);
});
after(async () => {
  mock.timers.reset();
  await world?.close();
});
beforeEach(() => {
  // Ten more minutes without any timer.
  asleep += 10 * 60_000;
  if (!skip) mock.timers.enable({ apis: ['Date'], now: Date.now() + asleep });
});
afterEach(() => mock.timers.reset());

/** A test that ended an hour ago and still holds 3 credits: nobody started it. */
async function endedWhileAsleep() {
  const students = await world.students(academyId, 3);
  const id = await world.insert('assessments', {
    academy_id: academyId,
    public_code: `${world.stamp}${students[0]}`,
    name: 'Weekly',
    levels: '{2}',
    time_limit_minutes: 10,
    question_counts: '{"add_sub": 1}',
    status: 'sent',
    sent_at: new Date(Date.now() - 24 * 3600e3),
    ends_at: new Date(Date.now() - 3600e3),
    credits_held: 3,
  });
  for (const student_id of students) {
    await world.insert('attempts', { assessment_id: id, student_id, academy_id: academyId, level: 2 });
  }
  return id;
}
const read = async (call) => {
  const res = await call;
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return res.body;
};

test("the academy's Home", { skip }, async () => {
  await endedWhileAsleep();
  assert.equal((await read(academy.get('/home'))).home.creditsLeft, 100);
});

test("the academy's plan", { skip }, async () => {
  await endedWhileAsleep();
  assert.equal((await read(academy.get('/plan'))).plan.creditsLeft, 100);
});

test("the Owner's page of one Assessment", { skip }, async () => {
  const id = await endedWhileAsleep();
  const { assessment } = await read(owner.get(`/academies/${academyId}/assessments/${id}`));
  assert.equal(assessment.status, 'closed');
});
