// AOS26: Academy app add or remove students after Send (app ticket #20),
// called the way the app calls them. A pretend store stands in for Postgres;
// the SQL (credits held and back, who can be removed) is in
// db-academy-assessment-students.test.js.

import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../app.js';
import { signToken } from '../middlewares/auth.js';
import { academyAssessmentStore } from '../models/academyAssessment.model.js';
import { parentMessages } from '../services/academy.assessment.js';
import { sendFamilyMessages } from '../services/familyMessage.service.js';
import { sessionLookups } from '../services/session.service.js';
import { memoryTransport, useTransports } from '../services/transport.js';
import { AppError } from '../utils/httpError.js';
import { pretendMessageLog } from './helpers/messageLog.js';

let rows;
let added;
let removed;
let mail;
let inApp;
let undo;

beforeEach(() => {
  rows = {
    1: { id: 1, academy_id: 1, public_code: 'AST-ABC', name: 'Weekly 14', status: 'sent', levels: [2] },
    2: { id: 2, academy_id: 2, public_code: 'AST-XYZ', name: 'Theirs', status: 'sent', levels: [1] },
  };
  for (const r of Object.values(rows))
    Object.assign(r, { time_limit_minutes: 10, ends_at: '2099-01-18T14:30:00.000Z' });
  added = [];
  removed = [];
  mail = memoryTransport();
  inApp = memoryTransport();
  undo = useTransports({ email: mail, whatsapp: memoryTransport(), in_app: inApp });
});
afterEach(() => undo());

academyAssessmentStore.find = async (academyId, id) => {
  const r = rows[id];
  return r && r.academy_id === academyId ? { ...r, students: [] } : null;
};
academyAssessmentStore.addStudents = async (academyId, id, studentIds) => {
  const t = rows[id];
  if (!t || t.academy_id !== academyId) throw new AppError(404, 'NOT_FOUND', 'No such test.');
  added.push([academyId, id, studentIds]);
  const students = studentIds.map((s) => ({
    id: s,
    name: `Kid ${s}`,
    level: 2,
    email: `parent${s}@test.local`,
  }));
  const messages = parentMessages('assessment_sent', { assessment: t, academyName: 'Sri Abacus', students });
  return { assessment: t, tell: () => sendFamilyMessages(messages) };
};
academyAssessmentStore.removeStudent = async (academyId, id, studentId) => {
  const t = rows[id];
  if (!t || t.academy_id !== academyId) throw new AppError(404, 'NOT_FOUND', 'No such test.');
  removed.push([academyId, id, studentId]);
  return { creditsReturned: 1 };
};
const logged = pretendMessageLog();
academyAssessmentStore.tick = async () => {};
sessionLookups.academy = async () => new Date('2026-01-01T00:00:00Z');

const app = createApp();
const as = (req, academyId = 1) =>
  req.set(
    'Authorization',
    `Bearer ${signToken({ sub: String(academyId), role: 'academy', academyId }, null)}`,
  );

test('adding sends the picked students once each and messages their families in-app', async () => {
  const res = await as(request(app).post('/api/academy/assessments/1/students')).send({
    studentIds: [7, '8', 7],
  });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.deepEqual(added, [[1, 1, [7, 8]]]);
  assert.equal(res.body.added, 2);
  assert.deepEqual(
    logged.map((m) => [m.channel, m.trigger, m.studentId]),
    [
      ['in_app', 'assessment_sent', 7],
      ['in_app', 'assessment_sent', 8],
    ],
  );
  assert.equal(inApp.sent[0].subject, 'Weekly 14: a test for Kid 7');
  assert.deepEqual(mail.sent, [], 'no email any more');
});

test('adding needs at least one real student id', async () => {
  for (const studentIds of [undefined, [], ['x'], [0], 'all']) {
    const res = await as(request(app).post('/api/academy/assessments/1/students')).send({ studentIds });
    assert.equal(res.status, 400, JSON.stringify(res.body));
    assert.equal(res.body.error.field, 'studentIds');
  }
  assert.deepEqual(added, []);
});

test('removing a student says one credit came back', async () => {
  const res = await as(request(app).delete('/api/academy/assessments/1/students/7'));
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.deepEqual(removed, [[1, 1, 7]]);
  assert.equal(res.body.creditsReturned, 1);
  assert.equal(res.body.assessment.name, 'Weekly 14');
});

test("tenant isolation: another academy's assessment can't be added to or removed from", async () => {
  assert.equal(
    (await as(request(app).post('/api/academy/assessments/2/students')).send({ studentIds: [7] })).status,
    404,
  );
  assert.equal((await as(request(app).delete('/api/academy/assessments/2/students/9'))).status, 404);
  assert.deepEqual([added, removed, inApp.sent], [[], [], []]);
});
