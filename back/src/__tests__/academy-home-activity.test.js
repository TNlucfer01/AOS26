// AOS26: Academy app Home activity (app ticket #7): Needs you, last test,
// top students and recent assessments. A pretend store, keyed by academy,
// stands in for Postgres; the route is called the way the app does (seam 1).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../app.js';
import { signToken } from '../middlewares/auth.js';
import { academyHomeStore } from '../models/academyHome.model.js';
import { sessionLookups } from '../services/session.service.js';

const data = {
  1: {
    waiting: [{ id: '31', name: 'Kavin', level: 2 }],
    unpaid: [
      {
        competition_id: '4',
        competition_name: 'State Abacus 2027',
        entries: '3',
        fee_per_student_paise: 25000,
        exam_opens_at: new Date('2027-02-01'),
      },
    ],
    lastTest: [
      {
        id: '9',
        name: 'Weekly test 6',
        sent_at: new Date('2027-01-03T04:00:00Z'),
        level: 1,
        took: '5',
        average_accuracy: '82.4',
      },
      {
        id: '9',
        name: 'Weekly test 6',
        sent_at: new Date('2027-01-03T04:00:00Z'),
        level: 2,
        took: '3',
        average_accuracy: '71.0',
      },
    ],
    top: [{ level: 0, id: '12', name: 'Anu', average_accuracy: '96.5', tests: '4' }],
    recent: [
      {
        id: '10',
        name: 'Weekly test 7',
        status: 'sent',
        sent_at: new Date(),
        assigned: '8',
        took: '2',
        average_score: '18.5',
      },
      {
        id: '9',
        name: 'Weekly test 6',
        status: 'closed',
        sent_at: new Date(),
        assigned: '8',
        took: '8',
        average_score: null,
      },
    ],
  },
  2: { waiting: [], unpaid: [], lastTest: [], top: [], recent: [] },
};

const asked = [];
for (const key of [
  'waitingStudents',
  'unpaidEntries',
  'lastTestByLevel',
  'topStudents',
  'recentAssessments',
]) {
  const part = {
    waitingStudents: 'waiting',
    unpaidEntries: 'unpaid',
    lastTestByLevel: 'lastTest',
    topStudents: 'top',
    recentAssessments: 'recent',
  }[key];
  academyHomeStore[key] = async (academyId) => {
    asked.push(academyId);
    return data[academyId]?.[part] ?? [];
  };
}
sessionLookups.academy = async () => new Date('2026-01-01T00:00:00Z');

const app = createApp();
const get = (id, path = '/api/academy/home/activity') =>
  request(app)
    .get(path)
    .set('Authorization', `Bearer ${signToken({ sub: String(id), role: 'academy', academyId: id }, null)}`);

test('Needs you lists waiting students and unpaid competition entries', async () => {
  const res = await get(1);
  assert.equal(res.status, 200);
  const { needsYou } = res.body.activity;
  assert.deepEqual(needsYou.waitingApproval, [{ id: 31, name: 'Kavin', level: 2, levelName: 'Level 2' }]);
  assert.deepEqual(needsYou.unpaidEntries, [
    { competitionId: 4, competitionName: 'State Abacus 2027', entries: 3, amountPaise: 75000 },
  ]);
});

test('the last test, by level, and the top student per level', async () => {
  const { lastTest, topStudents } = (await get(1)).body.activity;
  assert.equal(lastTest.name, 'Weekly test 6');
  assert.deepEqual(lastTest.levels, [
    { level: 1, levelName: 'Level 1', took: 5, averageAccuracy: 82.4 },
    { level: 2, levelName: 'Level 2', took: 3, averageAccuracy: 71 },
  ]);
  assert.deepEqual(topStudents, [
    { level: 0, levelName: 'Pre-level', studentId: 12, name: 'Anu', averageAccuracy: 96.5, tests: 4 },
  ]);
});

test("recent assessments: running first, with took count, average and the server's words", async () => {
  const { recentAssessments } = (await get(1)).body.activity;
  assert.equal(recentAssessments[0].name, 'Weekly test 7');
  assert.equal(recentAssessments[0].running, true);
  assert.equal(recentAssessments[0].statusWords, 'Running');
  assert.equal(recentAssessments[0].took, 2);
  assert.equal(recentAssessments[0].assigned, 8);
  assert.equal(recentAssessments[0].averageScore, 18.5);
  assert.equal(recentAssessments[1].statusWords, 'Closed');
  assert.equal(recentAssessments[1].averageScore, null);
});

test('an academy with nothing yet gets empty parts, not an error', async () => {
  const { activity } = (await get(2)).body;
  assert.equal(activity.lastTest, null);
  assert.deepEqual(activity.needsYou, { waitingApproval: [], unpaidEntries: [] });
  assert.deepEqual(activity.recentAssessments, []);
});

test("tenant isolation: every query asks for the token's academy only", async () => {
  asked.length = 0;
  const res = await get(2, '/api/academy/home/activity?academyId=1');
  assert.equal(res.status, 200);
  assert.ok(asked.length > 0);
  assert.ok(
    asked.every((id) => id === 2),
    `asked for ${asked}`,
  );
  assert.deepEqual(res.body.activity.needsYou.waitingApproval, []);
});
