// AOS26: Academy app student page (app ticket #10). Pretend stores stand in
// for Postgres; the route is called the way the app does (seam 1).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../app.js';
import { signToken } from '../middlewares/auth.js';
import { studentStore } from '../models/student.model.js';
import { academyStudentStore } from '../models/academyStudent.model.js';
import { sessionLookups } from '../services/session.service.js';
import { levelAt } from '../controllers/academyStudents.controller.js';

const students = new Map([
  [
    7,
    {
      id: 7,
      academy_id: 1,
      name: 'Anu',
      father_name: 'Kumar',
      mother_name: 'Lata',
      parent_phone: '9876543210',
      whatsapp: '9876543210',
      email: 'anu.parent@example.com',
      level: 2,
      status: 'active',
      roll_no: 'AB10007',
      login_username: 'AB10007',
      has_login: true,
      password_hash: 'never sent',
      created_at: new Date('2026-11-01T00:00:00Z'),
    },
  ],
  [8, { id: 8, academy_id: 2, name: 'Arun', level: 0, status: 'active', roll_no: 'AB10008' }],
]);

studentStore.findById = async (id) => students.get(Number(id));
studentStore.results = async (id) =>
  id === 7
    ? [
        {
          id: 31,
          assessment_id: 3,
          assessment_name: 'Weekly test 1',
          taken_at: new Date('2026-11-10T05:00:00Z'),
          score: 40,
          out_of: '50',
          accuracy_percent: '80.00',
          time_taken_seconds: 540,
          status: 'submitted',
        },
        {
          id: 32,
          assessment_id: 4,
          assessment_name: 'Weekly test 2',
          taken_at: new Date('2026-12-10T05:00:00Z'),
          score: 45,
          out_of: '50',
          accuracy_percent: '90.00',
          time_taken_seconds: 600,
          status: 'auto_submitted',
        },
      ]
    : [];
studentStore.levelHistory = async (id) =>
  id === 7
    ? [{ from_level: 1, to_level: 2, note: 'Passed level 1', created_at: new Date('2026-12-01T00:00:00Z') }]
    : [];
// The delete rule (#11) reads the student's history; Anu has taken tests.
studentStore.deleteHistory = async (id) => ({ hasAttempts: id === 7, hasRegistrations: false });
// The archive rules (#92): Anu is active with nothing in progress.
studentStore.archiveFacts = async (id) => ({
  ...students.get(Number(id)),
  hasOpenAssessments: false,
  hasOpenRegistrations: false,
});
studentStore.unarchiveFacts = async (id) => ({
  status: students.get(Number(id)).status,
  used: 1,
  limit: 100,
});
let askedCertificates;
academyStudentStore.certificates = async (studentId, academyId) => {
  askedCertificates = { studentId, academyId };
  return studentId === 7
    ? [
        {
          id: 1,
          file_url: null,
          created_at: new Date('2026-12-12T00:00:00Z'),
          competition_name: 'State Abacus 2026',
          rank_in_level: 2,
          level: 1,
        },
      ]
    : [];
};
sessionLookups.academy = async () => new Date('2026-01-01T00:00:00Z');

const app = createApp();
const get = (academyId, id) =>
  request(app)
    .get(`/api/academy/students/${id}`)
    .set(
      'Authorization',
      `Bearer ${signToken({ sub: String(academyId), role: 'academy', academyId }, null)}`,
    );

test('details, never the password hash', async () => {
  const res = await get(1, 7);
  assert.equal(res.status, 200);
  const s = res.body.student;
  assert.equal(s.name, 'Anu');
  assert.equal(s.fatherName, 'Kumar');
  assert.equal(s.levelName, 'Level 2');
  assert.equal(s.username, 'AB10007');
  assert.equal(s.hasLogin, true);
  assert.ok(!JSON.stringify(res.body).includes('never sent'));
  assert.equal(res.body.canDelete.ok, false);
  assert.deepEqual(res.body.canArchive, { ok: true });
  assert.equal(res.body.canUnarchive.code, 'NOT_ARCHIVED');
  assert.equal(s.archivedAt, null);
});

test('marks history oldest first, with the level at the time, marks and time', async () => {
  const { results } = (await get(1, 7)).body;
  assert.deepEqual(
    results.map((r) => [r.name, r.levelName, r.score, r.outOf, r.accuracyPercent, r.timeTakenSeconds]),
    [
      ['Weekly test 1', 'Level 1', 40, 50, 80, 540],
      ['Weekly test 2', 'Level 2', 45, 50, 90, 600],
    ],
  );
  assert.equal(results[1].autoSubmitted, true);
  assert.deepEqual(
    results.map((r) => r.attemptId),
    [31, 32],
    'a test row opens Attempt review (#82)',
  );
});

test('certificates and level history show when there are any', async () => {
  const { certificates, levelHistory } = (await get(1, 7)).body;
  assert.deepEqual(certificates[0], {
    id: 1,
    title: 'State Abacus 2026',
    levelName: 'Level 1',
    rankInLevel: 2,
    fileUrl: null,
    createdAt: '2026-12-12T00:00:00.000Z',
  });
  assert.equal(levelHistory[0].toLevelName, 'Level 2');
  assert.equal(askedCertificates.academyId, 1);
});

test("tenant isolation: another academy's student is not found", async () => {
  const res = await get(1, 8);
  assert.equal(res.status, 404);
  assert.equal(res.body.student, undefined);
  assert.equal((await get(2, 7)).status, 404);
});

test('levelAt: before any change, after one, and with none', () => {
  const history = [
    { from_level: 1, to_level: 2, created_at: '2026-12-01T00:00:00Z' },
    { from_level: 0, to_level: 1, created_at: '2026-10-01T00:00:00Z' },
  ];
  assert.equal(levelAt('2026-09-01T00:00:00Z', history, 2), 0);
  assert.equal(levelAt('2026-11-01T00:00:00Z', history, 2), 1);
  assert.equal(levelAt('2026-12-05T00:00:00Z', history, 2), 2);
  assert.equal(levelAt('2026-12-05T00:00:00Z', [], 3), 3);
});
