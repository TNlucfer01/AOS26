// AOS26: Academy app Assessment results by level (app ticket #18), and
// Remind for those who haven't taken it. A pretend store stands in for
// Postgres; messages go through the in-memory transport.

import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../app.js';
import { signToken } from '../middlewares/auth.js';
import { academyAssessmentStore } from '../models/academyAssessment.model.js';
import { notificationStore } from '../models/notification.model.js';
import { resultsByLevel } from '../services/academy.assessment.js';
import { sessionLookups } from '../services/session.service.js';
import { memoryTransport, useTransports } from '../services/transport.js';

const attempt = (id, name, level, status, score = null, time = null, rollNo = null) => ({
  id,
  student_id: id + 100,
  name,
  roll_no: rollNo ?? `R-${id}`,
  level,
  status,
  score,
  time_taken_seconds: time,
  email: `p${id}@test.local`,
  whatsapp: `9876500${String(id).padStart(3, '0')}`,
});

let data;
let mail;
let inApp;
let whatsapp;
let undo;

beforeEach(() => {
  data = {
    1: {
      academyId: 1,
      assessment: {
        id: 1,
        public_code: 'AST-ABC',
        name: 'Weekly 14',
        status: 'sent',
        ends_at: '2099-12-18T14:30:00.000Z',
        time_limit_minutes: 10,
        academy_name: 'Sri Abacus',
      },
      attempts: [
        attempt(1, 'Asha K.', 2, 'submitted', 46, 492, 'A-101'),
        attempt(2, 'Meena R.', 2, 'auto_submitted', 44, 541, 'A-102'),
        attempt(3, 'Bala', 2, 'submitted', 44, 541, 'A-103'),
        attempt(4, 'Karthik S.', 5, 'submitted', 19, 460, 'A-104'),
        attempt(5, 'Ravi M.', 2, 'assigned', null, null, 'A-105'),
        attempt(6, 'Divya', 5, 'started', null, null, 'A-106'),
      ],
      outOfByLevel: { 2: 50, 5: 20 },
    },
    2: {
      academyId: 2,
      assessment: { id: 2, public_code: 'AST-X', name: 'Theirs', status: 'sent', academy_name: 'Other' },
      attempts: [attempt(9, 'Arun', 1, 'assigned')],
      outOfByLevel: { 1: 10 },
    },
  };
  mail = memoryTransport();
  whatsapp = memoryTransport();
  inApp = memoryTransport();
  undo = useTransports({ email: mail, whatsapp, in_app: inApp });
});
afterEach(() => undo());

academyAssessmentStore.results = async (academyId, id) => {
  const d = data[id];
  return d && d.academyId === academyId ? d : null;
};
Object.assign(notificationStore, { start: async () => 1, finish: async () => {} });
academyAssessmentStore.tick = async () => {};
sessionLookups.academy = async () => new Date('2026-01-01T00:00:00Z');

const app = createApp();
const as = (req, academyId) =>
  req.set(
    'Authorization',
    `Bearer ${signToken({ sub: String(academyId), role: 'academy', academyId }, null)}`,
  );

test('results group by level, sorted by marks then time, with Rank in Level N', async () => {
  const res = await as(request(app).get('/api/academy/assessments/1/results'), 1);
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.deepEqual([res.body.took, res.body.assigned], [4, 6]);
  assert.equal(res.body.averageWords, '38.3');
  assert.equal(res.body.bestWords, '46/50');
  assert.equal(res.body.averageTimeSeconds, 509);
  const [l2, l5] = res.body.levels;
  assert.equal(l2.levelName, 'Level 2');
  assert.deepEqual(
    l2.rows.map((r) => [r.rank, r.name, r.rollNo, r.marksWords, r.timeTakenSeconds]),
    [
      [1, 'Asha K.', 'A-101', '46/50', 492],
      [2, 'Bala', 'A-103', '44/50', 541],
      [2, 'Meena R.', 'A-102', '44/50', 541],
    ],
    'a tie shares its rank',
  );
  assert.equal(l2.rows[0].rankWords, 'Rank 1 in Level 2');
  assert.equal(l2.rows[0].archived, false);
  assert.deepEqual(
    l5.rows.map((r) => [r.rank, r.name, r.marksWords]),
    [[1, 'Karthik S.', '19/20']],
  );
  assert.equal(l2.rows[0].studentId, 101, 'a row opens the student page');
  assert.equal(l2.rows[0].attemptId, 1, 'a row opens Attempt review (#82)');
});

test('a row says when the student is archived now', async () => {
  data[1].attempts[0].student_status = 'archived';
  const res = await as(request(app).get('/api/academy/assessments/1/results'), 1);
  assert.equal(res.body.levels[0].rows[0].archived, true);
});

test('Not taken yet lists the rest, at the bottom', async () => {
  const res = await as(request(app).get('/api/academy/assessments/1/results'), 1);
  assert.deepEqual(
    res.body.notTaken.map((s) => [s.name, s.levelName]),
    [
      ['Ravi M.', 'Level 2'],
      ['Divya', 'Level 5'],
    ],
  );
});

test("Remind messages in-app only the families of students who haven't taken it", async () => {
  const res = await as(request(app).post('/api/academy/assessments/1/remind'), 1);
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.reminded, 2);
  assert.deepEqual(
    inApp.sent.map((m) => [m.channel, m.trigger, m.studentId, m.about]),
    [
      ['in_app', 'assessment_reminder', 105, 'Weekly 14'],
      ['in_app', 'assessment_reminder', 106, 'Weekly 14'],
    ],
  );
  assert.deepEqual([mail.sent, whatsapp.sent], [[], []], 'no email or WhatsApp any more');
  assert.deepEqual(res.body.messages, { sent: 2, failed: 0 });
  assert.match(inApp.sent[0].text, /Ravi M\. hasn't taken Weekly 14 yet/);
  assert.doesNotMatch(inApp.sent[0].text, /https?:/);
});

test('Remind can be pressed again later', async () => {
  await as(request(app).post('/api/academy/assessments/1/remind'), 1);
  await as(request(app).post('/api/academy/assessments/1/remind'), 1);
  assert.equal(inApp.sent.length, 4);
});

test('a closed assessment has nothing to remind', async () => {
  data[1].assessment.status = 'closed';
  const res = await as(request(app).post('/api/academy/assessments/1/remind'), 1);
  assert.equal(res.status, 409);
  assert.equal(res.body.error.code, 'NOT_RUNNING');
});

test("tenant isolation: another academy's results and Remind are not found", async () => {
  assert.equal((await as(request(app).get('/api/academy/assessments/2/results'), 1)).status, 404);
  assert.equal((await as(request(app).post('/api/academy/assessments/2/remind'), 1)).status, 404);
  assert.equal(inApp.sent.length, 0);
});

test('resultsByLevel works out the average, best and average time tiles', () => {
  const r = resultsByLevel(data[1].attempts, data[1].outOfByLevel);
  assert.equal(r.average, 38.3);
  assert.equal(r.averageWords, '38.3');
  assert.equal(r.best, 46);
  assert.equal(r.bestWords, '46/50');
  // (492 + 541 + 541 + 460) / 4 = 508.5 -> 509
  assert.equal(r.averageTimeSeconds, 509);
  assert.equal(r.levels[0].rows[0].rollNo, 'A-101');
  assert.equal(r.notTaken[0].rollNo, 'A-105');

  const sameLevel = resultsByLevel(data[1].attempts.slice(0, 3), { 2: 50 });
  assert.equal(sameLevel.average, 44.7);
  assert.equal(sameLevel.averageWords, '44.7/50');
  assert.equal(sameLevel.bestWords, '46/50');

  assert.deepEqual(resultsByLevel([], {}), {
    took: 0,
    assigned: 0,
    average: null,
    averageWords: null,
    best: null,
    bestWords: null,
    averageTimeSeconds: null,
    levels: [],
    notTaken: [],
  });
});

test('results include best, average time and rollNo', async () => {
  const res = await as(request(app).get('/api/academy/assessments/1/results'), 1);
  assert.equal(res.status, 200);
  assert.equal(res.body.best, 46);
  assert.equal(res.body.bestWords, '46/50');
  assert.equal(res.body.averageTimeSeconds, 509);
  const [l2] = res.body.levels;
  assert.equal(l2.rows[0].rollNo, 'A-101');
});
