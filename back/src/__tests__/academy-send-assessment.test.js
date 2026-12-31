// AOS26: Academy app Send an assessment (app ticket #17). The store's Send
// is a pretend copy of the SQL's rules (the credit lock itself runs on a
// real database in db-academy-assessments.test.js); messages go through the
// in-memory transport, so nothing leaves this computer. Since #98 (AD-20) the
// Send message goes in-app only, never by email or WhatsApp.

import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../app.js';
import { signToken } from '../middlewares/auth.js';
import { academyAssessmentStore } from '../models/academyAssessment.model.js';
import { assessmentSentMessage, creditsShort, parentMessages } from '../services/academy.assessment.js';
import { sendFamilyMessages } from '../services/familyMessage.service.js';
import { assertCan } from '../services/academy.standing.js';
import { sessionLookups } from '../services/session.service.js';
import { memoryTransport, useTransports } from '../services/transport.js';
import { AppError } from '../utils/httpError.js';
import { pretendMessageLog } from './helpers/messageLog.js';

const FUTURE = new Date(Date.now() + 30 * 864e5);
const PAST = new Date(Date.now() - 864e5);
const ENDS = new Date(Date.now() + 2 * 864e5);

let academies;
let assessments;
let copied;
let mail;
let whatsapp;
let inApp;
let undo;

const kid = (id, academyId, level, extra = {}) => ({
  id,
  academy_id: academyId,
  name: `Kid ${id}`,
  level,
  email: `parent${id}@test.local`,
  whatsapp: `98765${String(id).padStart(5, '0')}`,
  ...extra,
});

beforeEach(() => {
  academies = {
    1: { name: 'Sri Abacus', status: 'active', plan_ends_at: FUTURE, credits_total: 10, credits_used: 5 },
    2: { name: 'Other', status: 'active', plan_ends_at: PAST, credits_total: 10, credits_used: 0 },
  };
  assessments = [
    {
      id: 1,
      academy_id: 1,
      public_code: 'AST-ABC',
      name: 'Weekly 14',
      status: 'draft',
      time_limit_minutes: 10,
      ends_at: ENDS,
      counts_by_level: { 2: { add_sub: 20, multiply: 0, divide: 0 } },
      students: [kid(1, 1, 2), kid(2, 1, 2, { email: null })],
      credits_held: 0,
    },
    {
      id: 2,
      academy_id: 1,
      public_code: 'AST-DEF',
      name: 'Weekly 15',
      status: 'draft',
      time_limit_minutes: 10,
      ends_at: ENDS,
      counts_by_level: { 2: { add_sub: 20 } },
      students: [kid(3, 1, 2), kid(4, 1, 2), kid(5, 1, 2), kid(6, 1, 2)],
      credits_held: 0,
    },
    {
      id: 3,
      academy_id: 2,
      public_code: 'AST-XYZ',
      name: 'Theirs',
      status: 'draft',
      time_limit_minutes: 10,
      ends_at: ENDS,
      counts_by_level: { 1: { add_sub: 10 } },
      students: [kid(9, 2, 1)],
      credits_held: 0,
    },
  ];
  copied = [];
  mail = memoryTransport();
  whatsapp = memoryTransport();
  inApp = memoryTransport();
  undo = useTransports({ email: mail, whatsapp, in_app: inApp });
});
afterEach(() => undo());

// The same rules as the SQL in models/academyAssessment.model.js.
academyAssessmentStore.send = async (academyId, id) => {
  const academy = academies[academyId];
  assertCan(academy, 'sendAssessment');
  const t = assessments.find((a) => a.id === id && a.academy_id === academyId);
  if (!t) throw new AppError(404, 'NOT_FOUND', 'No such test.');
  if (t.status !== 'draft') throw new AppError(409, 'NOT_DRAFT', 'This test has already been sent.');
  const held = assessments
    .filter((a) => a.academy_id === academyId && a.status === 'sent')
    .reduce((n, a) => n + a.credits_held, 0);
  const short = creditsShort(t.students.length, academy.credits_total - academy.credits_used - held);
  if (short) {
    throw new AppError(409, 'CREDITS_SHORT', short.message, null, {
      needed: short.needed,
      have: short.have,
      missing: short.missing,
      offers: ['remove_students', 'buy_addon'],
    });
  }
  for (const level of new Set(t.students.map((s) => s.level))) copied.push({ assessmentId: id, level });
  t.status = 'sent';
  t.credits_held = t.students.length;
  const messages = parentMessages('assessment_sent', {
    assessment: t,
    academyName: academy.name,
    students: t.students,
  });
  return { assessment: t, tell: () => sendFamilyMessages(messages) };
};
academyAssessmentStore.find = async (academyId, id) => {
  const t = assessments.find((a) => a.id === id && a.academy_id === academyId);
  return t && { ...t, levels: [2], student_count: t.students.length, took_count: 0 };
};
const logged = pretendMessageLog();
academyAssessmentStore.tick = async () => {};
sessionLookups.academy = async () => new Date('2026-01-01T00:00:00Z');

const app = createApp();
const send = (academyId, id) =>
  request(app)
    .post(`/api/academy/assessments/${id}/send`)
    .set(
      'Authorization',
      `Bearer ${signToken({ sub: String(academyId), role: 'academy', academyId }, null)}`,
    );

test('Send holds a credit per student, copies questions per level and messages each family in-app', async () => {
  const res = await send(1, 1);
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.assessment.status, 'sent');
  assert.equal(res.body.assessment.statusWords, 'Running');
  assert.equal(res.body.creditsHeld, 2);
  assert.deepEqual(copied, [{ assessmentId: 1, level: 2 }], 'one paper per level');

  assert.deepEqual(
    logged.map((m) => [m.channel, m.studentId, m.about]),
    [
      ['in_app', 1, 'Weekly 14'],
      ['in_app', 2, 'Weekly 14'],
    ],
    'every family, even Kid 2 with no email',
  );
  assert.deepEqual([mail.sent, whatsapp.sent], [[], []], 'no email or WhatsApp any more');
  const text = inApp.sent[0].text;
  assert.match(text, /Weekly 14/);
  assert.match(text, /10 minutes/);
  assert.match(text, /Please take it before \d+ \w+, \d+:\d\d (am|pm)/);
  assert.doesNotMatch(text, /https?:/);
  assert.equal(inApp.sent[0].subject, 'Weekly 14: a test for Kid 1');
  assert.equal(logged[0].periodKey, 'assessment_sent:1:1:in_app');
  assert.deepEqual(res.body.messages, { sent: 2, failed: 0 });
});

test('Send refuses when credits are short, with the number missing and the ways out', async () => {
  // 5 left; Weekly 15 is for 4, so after Weekly 14 holds 2 there are 3.
  assert.equal((await send(1, 1)).status, 200);
  const res = await send(1, 2);
  assert.equal(res.status, 409);
  assert.equal(res.body.error.code, 'CREDITS_SHORT');
  assert.deepEqual([res.body.error.needed, res.body.error.have, res.body.error.missing], [4, 3, 1]);
  assert.deepEqual(res.body.error.offers, ['remove_students', 'buy_addon']);
  assert.equal(res.body.error.message, 'You need 4 credits and have 3. Remove 1 student or buy extras.');
  assert.equal(inApp.sent.length, 2, 'nobody was messaged for Weekly 15');
});

test('a sent assessment is not sent twice', async () => {
  await send(1, 1);
  const again = await send(1, 1);
  assert.equal(again.status, 409);
  assert.equal(again.body.error.code, 'NOT_DRAFT');
});

test("with an expired plan, the server's reason comes with Renew", async () => {
  const res = await send(2, 3);
  assert.equal(res.status, 409);
  assert.equal(res.body.error.code, 'NOT_ACTIVE');
  assert.deepEqual(res.body.error.offers, ['renew']);
  assert.match(res.body.error.message, /can't send tests/);
});

test("tenant isolation: another academy can't send this academy's draft", async () => {
  academies[2].plan_ends_at = FUTURE;
  const res = await send(2, 1);
  assert.equal(res.status, 404);
  assert.equal(assessments[0].status, 'draft');
});

test('the parent message has the test name and end time, and no web link', () => {
  const m = assessmentSentMessage({
    studentName: 'Asha',
    academyName: 'Sri Abacus',
    assessmentName: 'Weekly 14',
    endsAt: '2026-12-18T14:30:00.000Z', // 8:00 pm IST
    minutes: 10,
  });
  assert.equal(m.subject, 'Weekly 14: a test for Asha');
  assert.match(m.text, /Please take it before 18 Dec, 8:00 pm\./);
  assert.doesNotMatch(m.text, /https?:/);
});
