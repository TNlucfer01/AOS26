// AOS26: Academy app end time, Close early and auto-submit (app ticket #19),
// called the way the app calls them. A pretend store stands in for Postgres;
// the SQL (credits back, auto-submit) is in db-academy-assessment-end-time.

import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../app.js';
import { signToken } from '../middlewares/auth.js';
import { academyAssessmentStore } from '../models/academyAssessment.model.js';
import { closeCredits } from '../services/academy.assessment.js';
import { attemptDeadline } from '../services/assessment.attempt.js';
import { sessionLookups } from '../services/session.service.js';

let rows;
let closed;
let moved;

beforeEach(() => {
  rows = {
    1: { id: 1, academy_id: 1, name: 'Weekly 14', status: 'sent', levels: [2], time_limit_minutes: 10 },
    2: { id: 2, academy_id: 2, name: 'Theirs', status: 'sent', levels: [1], time_limit_minutes: 10 },
    3: { id: 3, academy_id: 1, name: 'Weekly 12', status: 'closed', levels: [2], time_limit_minutes: 10 },
    4: { id: 4, academy_id: 1, name: 'Draft', status: 'draft', levels: [2], time_limit_minutes: 10 },
  };
  for (const r of Object.values(rows)) r.ends_at = '2099-01-18T14:30:00.000Z';
  closed = [];
  moved = [];
});

academyAssessmentStore.find = async (academyId, id) => {
  const r = rows[id];
  return r && r.academy_id === academyId ? { ...r, students: [] } : null;
};
academyAssessmentStore.close = async (academyId, id) => {
  closed.push([academyId, id]);
  rows[id].status = 'closed';
  return { creditsReturned: 1 };
};
academyAssessmentStore.moveEnd = async (academyId, id, endsAt) => {
  moved.push([academyId, id, endsAt.toISOString()]);
  rows[id].ends_at = endsAt.toISOString();
};
academyAssessmentStore.tick = async () => {};
sessionLookups.academy = async () => new Date('2026-01-01T00:00:00Z');

const app = createApp();
const as = (req, academyId = 1) =>
  req.set(
    'Authorization',
    `Bearer ${signToken({ sub: String(academyId), role: 'academy', academyId }, null)}`,
  );

test('Close early closes a running assessment and says how many credits came back', async () => {
  const res = await as(request(app).post('/api/academy/assessments/1/close'));
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.deepEqual(closed, [[1, 1]]);
  assert.equal(res.body.creditsReturned, 1);
  assert.equal(res.body.assessment.status, 'closed');
  assert.equal(res.body.assessment.statusWords, 'Closed');
});

test('Close early only works while it is running', async () => {
  for (const id of [3, 4]) {
    const res = await as(request(app).post(`/api/academy/assessments/${id}/close`));
    assert.equal(res.status, 409, JSON.stringify(res.body));
    assert.equal(res.body.error.code, 'NOT_RUNNING');
  }
  assert.deepEqual(closed, []);
});

test('the end time can be moved while it is running', async () => {
  const endsAt = '2099-02-01T14:30:00.000Z';
  const res = await as(request(app).post('/api/academy/assessments/1/end-time').send({ endsAt }));
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.deepEqual(moved, [[1, 1, endsAt]]);
  assert.equal(res.body.assessment.endsAt, endsAt);
});

test('the new end time has to be a real time in the future', async () => {
  for (const endsAt of ['2020-01-01T00:00:00.000Z', 'soon', undefined]) {
    const res = await as(request(app).post('/api/academy/assessments/1/end-time').send({ endsAt }));
    assert.equal(res.status, 400, JSON.stringify(res.body));
    assert.equal(res.body.error.field, 'endsAt');
  }
  assert.deepEqual(moved, []);
});

test('the end time of a closed or draft assessment is not moved here', async () => {
  const endsAt = '2099-02-01T14:30:00.000Z';
  for (const id of [3, 4]) {
    const res = await as(request(app).post(`/api/academy/assessments/${id}/end-time`).send({ endsAt }));
    assert.equal(res.status, 409, JSON.stringify(res.body));
    assert.equal(res.body.error.code, 'NOT_RUNNING');
  }
  assert.deepEqual(moved, []);
});

test("tenant isolation: another academy's assessment can't be closed or moved", async () => {
  const endsAt = '2099-02-01T14:30:00.000Z';
  assert.equal((await as(request(app).post('/api/academy/assessments/2/close'))).status, 404);
  assert.equal(
    (await as(request(app).post('/api/academy/assessments/2/end-time').send({ endsAt }))).status,
    404,
  );
  assert.deepEqual([closed, moved], [[], []]);
  assert.equal(rows[2].status, 'sent');
});

test('closeCredits: those who never started get their credit back, the rest are used', () => {
  assert.deepEqual(closeCredits({ held: 5, notStarted: 2 }), { returned: 2, used: 3 });
  assert.deepEqual(closeCredits({ held: 0, notStarted: 0 }), { returned: 0, used: 0 });
  // Never gives back more than it held.
  assert.deepEqual(closeCredits({ held: 1, notStarted: 3 }), { returned: 1, used: 0 });
});

test('attemptDeadline: a student keeps their full minutes, even past the end time', () => {
  const startedAt = new Date('2027-01-18T14:25:00Z'); // 5 minutes before the end
  assert.equal(attemptDeadline({ startedAt, minutes: 10 }).toISOString(), '2027-01-18T14:35:00.000Z');
});
