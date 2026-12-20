// AOS26: Attempt review route tests (#82, AD-22, seam 1).

import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../app.js';
import { academyLoginStore } from '../models/academyLogin.model.js';
import { academyAssessmentStore } from '../models/academyAssessment.model.js';
import { sessionLookups } from '../services/session.service.js';
import { hashPassword } from '../services/password.service.js';

const PASSWORD = 'academy pass 42';
const HASH = await hashPassword(PASSWORD);
const FUTURE = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);

let attemptsById;
let questionsByAttemptId;
let peerAttemptsByAttemptId;

const academies = new Map([
  [
    1,
    {
      id: 1,
      name: 'Sri Abacus',
      email: 'sri@test.local',
      login_username: 'sri@test.local',
      password_hash: HASH,
      status: 'active',
      plan_ends_at: FUTURE,
      login_paused_at: null,
      password_changed_at: new Date('2026-01-01T00:00:00Z'),
    },
  ],
  [
    2,
    {
      id: 2,
      name: 'Other Academy',
      email: 'other@test.local',
      login_username: 'other@test.local',
      password_hash: HASH,
      status: 'active',
      plan_ends_at: FUTURE,
      login_paused_at: null,
      password_changed_at: new Date('2026-01-01T00:00:00Z'),
    },
  ],
]);

beforeEach(() => {
  attemptsById = new Map([
    [
      101,
      {
        id: 101,
        academy_id: 1,
        assessment_id: 10,
        assessment_name: 'Weekly 14',
        student_id: 11,
        student_name: 'Asha K.',
        level: 2,
        status: 'submitted',
        score: 2,
        accuracy_percent: '50.00',
        time_taken_seconds: 65,
      },
    ],
    [
      202,
      {
        id: 202,
        academy_id: 2,
        assessment_id: 20,
        assessment_name: 'Other Test',
        student_id: 21,
        student_name: 'Arun',
        level: 1,
        status: 'submitted',
        score: 1,
        accuracy_percent: '100.00',
        time_taken_seconds: 10,
      },
    ],
  ]);

  peerAttemptsByAttemptId = new Map([
    [
      101,
      [
        { id: 101, score: 2, time_taken_seconds: 65, name: 'Asha K.' },
        { id: 102, score: 4, time_taken_seconds: 50, name: 'Meena R.' },
      ],
    ],
    [202, [{ id: 202, score: 1, time_taken_seconds: 10, name: 'Arun' }]],
  ]);

  questionsByAttemptId = new Map([
    [
      101,
      [
        {
          id: 1,
          position: 1,
          type: 'add_sub',
          numbers: [45, 12, -8],
          answer: '49',
          answer_given: '49',
          is_correct: true,
          time_taken_ms: 6000,
        },
        {
          id: 2,
          position: 2,
          type: 'multiply',
          numbers: [34, 7],
          answer: '238',
          answer_given: '228',
          is_correct: false,
          time_taken_ms: 21000,
        },
        {
          id: 3,
          position: 3,
          type: 'divide',
          numbers: [96, 8],
          answer: '12',
          answer_given: null,
          is_correct: null,
          time_taken_ms: null,
        },
        {
          id: 4,
          position: 4,
          type: 'add_sub',
          numbers: [10, 5],
          answer: '15',
          answer_given: '15',
          is_correct: true,
          time_taken_ms: 14000,
        },
        {
          id: 5,
          position: 5,
          type: 'add_sub',
          numbers: [20, 3],
          answer: '23',
          answer_given: '23',
          is_correct: true,
          time_taken_ms: 11000,
        },
      ],
    ],
  ]);
});

Object.assign(academyLoginStore, {
  async findByLogin(username) {
    return [...academies.values()].find((a) => a.login_username === username.toLowerCase());
  },
  async findById(id) {
    return academies.get(Number(id));
  },
  async recordLogin() {},
});
sessionLookups.academy = async (_sub, payload) => academies.get(Number(payload.academyId))?.password_changed_at;

Object.assign(academyAssessmentStore, {
  async attemptReview(academyId, attemptId) {
    const attempt = attemptsById.get(Number(attemptId));
    if (!attempt || attempt.academy_id !== Number(academyId)) return null;
    return {
      attempt,
      peerAttempts: peerAttemptsByAttemptId.get(attempt.id) ?? [attempt],
      questions: questionsByAttemptId.get(attempt.id) ?? [],
    };
  },
});

const app = createApp();

async function tokenFor(id) {
  const res = await request(app)
    .post('/api/academy/auth/login')
    .send({ email: academies.get(id).email, password: PASSWORD });
  assert.equal(res.status, 200);
  return res.body.token;
}

test('GET /api/academy/attempts/:id returns questions, skipped, slowest 3, rank and byType', async () => {
  const token = await tokenFor(1);
  const res = await request(app).get('/api/academy/attempts/101').set('Authorization', `Bearer ${token}`);
  assert.equal(res.status, 200);

  assert.equal(res.body.attempt.studentName, 'Asha K.');
  assert.equal(res.body.attempt.assessmentName, 'Weekly 14');
  assert.equal(res.body.attempt.rank, 2);
  assert.equal(res.body.attempt.rankWords, 'Rank 2 in Level 2');
  assert.equal(res.body.attempt.outOf, 5);

  assert.deepEqual(res.body.byType, [
    { type: 'add_sub', label: 'Add/sub', right: 3, total: 3 },
    { type: 'multiply', label: 'Multiply', right: 0, total: 1 },
    { type: 'divide', label: 'Divide', right: 0, total: 1 },
  ]);

  assert.equal(res.body.questions.length, 5);
  assert.equal(res.body.questions[0].sum, '45 + 12 - 8');
  assert.equal(res.body.questions[0].status, 'right');
  assert.equal(res.body.questions[0].slow, false);

  assert.equal(res.body.questions[1].sum, '34 × 7');
  assert.equal(res.body.questions[1].status, 'wrong');
  assert.equal(res.body.questions[1].slow, true);

  assert.equal(res.body.questions[2].sum, '96 / 8');
  assert.equal(res.body.questions[2].status, 'skipped');
  assert.equal(res.body.questions[2].timeTakenMs, 0);
  assert.equal(res.body.questions[2].slow, false);

  // Slowest 3 are positions 2 (21000), 4 (14000), 5 (11000).
  assert.deepEqual(
    res.body.questions.filter((q) => q.slow).map((q) => q.position),
    [2, 4, 5],
  );
});

test('tenant isolation: another academy cannot view this attempt', async () => {
  const otherToken = await tokenFor(2);
  const res = await request(app).get('/api/academy/attempts/101').set('Authorization', `Bearer ${otherToken}`);
  assert.equal(res.status, 404);
});
