// AOS26: an Assessment whose end time has passed is not running, also in the
// minute before the clock closes it (or while the server slept). Every step
// that needs a running one asks the same rule (assertRunning).
// Skipped unless AOS26_DB_TEST=1.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { skip, testWorld } from './helpers/world.js';

const MINUTE = 60_000;
let world;
let store;

before(async () => {
  if (skip) return;
  world = await testWorld('END');
  await world.questions([2]);
  ({ academyAssessmentStore: store } = await import('../models/academyAssessment.model.js'));
});

after(async () => world?.close());

/** A sent Assessment for two students whose end time was `ago` ms ago. */
async function ended(ago = MINUTE) {
  const academy = await world.academy();
  const api = world.asAcademy(academy);
  const students = await world.students(academy, 2);
  const made = await api.post('/assessments', {
    name: 'Ended test',
    timeLimitMinutes: 10,
    endsAt: new Date(Date.now() + 864e5).toISOString(),
    studentIds: students,
    countsByLevel: { 2: { addSub: 1 } },
  });
  assert.equal(made.status, 201, JSON.stringify(made.body));
  const { id } = made.body.assessment;
  assert.equal((await api.post(`/assessments/${id}/send`)).status, 200);
  const endsAt = new Date(Date.now() - ago);
  await world.query(`UPDATE assessments SET ends_at = $2 WHERE id = $1`, [id, endsAt]);
  return { academy, api, id, students, endsAt };
}

const row = async (id) =>
  (await world.query(`SELECT status, ends_at FROM assessments WHERE id = $1`, [id])).rows[0];
const tomorrow = () => new Date(Date.now() + 864e5);

test('the Academy app sees it as closed at once', { skip }, async () => {
  const { api, id } = await ended();
  const list = (await api.get('/assessments')).body.assessments;
  assert.equal(list.find((a) => a.id === id).status, 'closed');
});

test('its end time cannot be moved to open it again', { skip }, async () => {
  const { api, id, endsAt } = await ended();
  const res = await api.post(`/assessments/${id}/end-time`, { endsAt: tomorrow().toISOString() });
  assert.equal(res.status, 409, JSON.stringify(res.body));
  assert.equal(res.body.error.code, 'NOT_RUNNING');
  const now = await row(id);
  assert.deepEqual([now.status, new Date(now.ends_at).toISOString()], ['closed', endsAt.toISOString()]);
});

test('no family is reminded of it', { skip }, async () => {
  const { api, id } = await ended();
  const before = world.messages.in_app.sent.length;
  const res = await api.post(`/assessments/${id}/remind`);
  assert.equal(res.status, 409, JSON.stringify(res.body));
  assert.equal(world.messages.in_app.sent.length, before);
});

test('the store refuses too, when the end comes after the clock has run', { skip }, async () => {
  const { academy, id, students, endsAt } = await ended(-10 * MINUTE); // ends in 10 minutes
  const justAfter = new Date(endsAt.getTime() + 1);
  const refused = { status: 409, code: 'NOT_RUNNING' };
  const extra = await world.student(academy);
  await assert.rejects(store.moveEnd(academy, id, tomorrow(), justAfter), refused);
  await assert.rejects(store.addStudents(academy, id, [extra], justAfter), refused);
  await assert.rejects(store.removeStudent(academy, id, students[0], justAfter), refused);
  assert.equal(new Date((await row(id)).ends_at).toISOString(), endsAt.toISOString());

  const justBefore = new Date(endsAt.getTime() - 1);
  await store.moveEnd(academy, id, tomorrow(), justBefore); // still running then
});
