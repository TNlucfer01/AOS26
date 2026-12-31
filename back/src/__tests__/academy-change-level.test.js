// AOS26: Academy app Change level with a reason (app ticket #12). A pretend
// store stands in for Postgres, keeping the real standing rule (changeLevel
// needs a running plan, D-26).

import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../app.js';
import { signToken } from '../middlewares/auth.js';
import { academyStudentStore } from '../models/academyStudent.model.js';
import { archivedRefusal } from '../models/student.model.js';
import { sessionLookups } from '../services/session.service.js';
import { assertCan } from '../services/academy.standing.js';
import { AppError } from '../utils/httpError.js';

const FUTURE = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
const PAST = new Date(Date.now() - 24 * 60 * 60 * 1000);

let students;
let promotions;
let academies;

beforeEach(() => {
  students = new Map([
    [1, { id: 1, academy_id: 1, level: 0 }],
    [2, { id: 2, academy_id: 1, level: 1 }],
    [3, { id: 3, academy_id: 1, level: 2 }],
    [4, { id: 4, academy_id: 1, level: 2, name: 'Ravi M.', status: 'archived' }],
    [9, { id: 9, academy_id: 2, level: 1 }],
  ]);
  promotions = [];
  academies = {
    1: { name: 'Academy 1', status: 'active', plan_ends_at: FUTURE },
    2: { name: 'Academy 2', status: 'active', plan_ends_at: PAST },
  };
});

// The same rules as the SQL in models/academyStudent.model.js.
academyStudentStore.changeLevel = async (academyId, ids, toLevel, reason) => {
  assertCan(academies[academyId], 'changeLevel');
  const mine = ids.map((id) => students.get(id)).filter((s) => s && s.academy_id === academyId);
  const archived = mine.filter((s) => s.status === 'archived');
  if (archived.length) throw archivedRefusal(archived);
  const rows = mine.filter((s) => s.status !== 'archived');
  if (rows.length !== ids.length) throw new AppError(404, 'NOT_FOUND', 'No such student.');
  const moving = rows.filter((s) => s.level !== toLevel);
  for (const s of moving) {
    promotions.push({ student_id: s.id, from_level: s.level, to_level: toLevel, note: reason });
    s.level = toLevel;
  }
  return { moved: moving, tell: async () => {} };
};
sessionLookups.academy = async () => new Date('2026-01-01T00:00:00Z');

const app = createApp();
const post = (academyId, body) =>
  request(app)
    .post('/api/academy/students/level')
    .set('Authorization', `Bearer ${signToken({ sub: String(academyId), role: 'academy', academyId }, null)}`)
    .send(body);

test('one student: saved as a Promotion with from, to and the reason', async () => {
  const res = await post(1, { studentIds: [1], toLevel: 1, reason: 'Passed Pre-level' });
  assert.equal(res.status, 200);
  assert.deepEqual(res.body, { changed: 1, toLevel: 1, toLevelName: 'Level 1' });
  assert.deepEqual(promotions, [{ student_id: 1, from_level: 0, to_level: 1, note: 'Passed Pre-level' }]);
});

test('many students with one reason; one already there is left as it is', async () => {
  const res = await post(1, { studentIds: [1, 2, 3], toLevel: 2, reason: 'Term 1 results' });
  assert.equal(res.body.changed, 2);
  assert.deepEqual(
    promotions.map((p) => [p.student_id, p.from_level, p.to_level]),
    [
      [1, 0, 2],
      [2, 1, 2],
    ],
  );
});

test('Pre-level is level 0; levels outside 0 to 8, an empty reason or no students are refused', async () => {
  assert.equal((await post(1, { studentIds: [2], toLevel: 0, reason: 'Back to basics' })).status, 200);
  assert.equal((await post(1, { studentIds: [2], toLevel: 9, reason: 'x' })).body.error.field, 'toLevel');
  assert.equal((await post(1, { studentIds: [2], toLevel: 3, reason: '  ' })).body.error.field, 'reason');
  assert.equal((await post(1, { studentIds: [], toLevel: 3, reason: 'x' })).body.error.field, 'studentIds');
});

test("an ended plan: the server's reason, offering Renew", async () => {
  const res = await post(2, { studentIds: [9], toLevel: 2, reason: 'Passed' });
  assert.equal(res.status, 409);
  assert.equal(res.body.error.code, 'NOT_ACTIVE');
  assert.match(res.body.error.message, /can't change levels/);
  assert.deepEqual(res.body.error.offers, ['renew']);
  assert.equal(students.get(9).level, 1);
});

test("tenant isolation: another academy's student in the list stops the whole change", async () => {
  const res = await post(1, { studentIds: [1, 9], toLevel: 3, reason: 'Passed' });
  assert.equal(res.status, 404);
  assert.equal(promotions.length, 0);
  assert.equal(students.get(1).level, 0, 'nothing changed');
  assert.equal(students.get(9).level, 1);
});

test('an Archived student is refused by name and nobody moves (AD-21)', async () => {
  const res = await post(1, { studentIds: [1, 4], toLevel: 3, reason: 'Term 1' });
  assert.equal(res.status, 409);
  assert.equal(res.body.error.code, 'STUDENT_ARCHIVED');
  assert.equal(res.body.error.message, 'Ravi M. is inactive. Make them active first to pick them.');
  assert.equal(promotions.length, 0);
  assert.equal(students.get(1).level, 0, 'nothing changed');
});
