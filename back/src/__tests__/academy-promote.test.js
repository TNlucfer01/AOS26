// AOS26: Academy app Promote tab (app ticket #21). A pretend store stands
// in for Postgres, keeping the real rules: the plan must be running
// (changeLevel, D-26), a student at Level 8 can't move up, and every query
// is fenced by the academy.

import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../app.js';
import { signToken } from '../middlewares/auth.js';
import { academyPromoteStore } from '../models/academyPromote.model.js';
import { sessionLookups } from '../services/session.service.js';
import { assertCan } from '../services/academy.standing.js';
import { AppError } from '../utils/httpError.js';
import { notificationStore } from '../models/notification.model.js';
import { promotionMessage } from '../models/levelMove.model.js';
import { sendFamilyMessages } from '../services/familyMessage.service.js';
import { memoryTransport, useTransports } from '../services/transport.js';
import { pretendMessageLog } from './helpers/messageLog.js';

// Promote tells each family in-app (#99); messages go to memory here.
let inApp = memoryTransport();
let mail = memoryTransport();
let whatsapp = memoryTransport();
const logged = pretendMessageLog();

const FUTURE = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
const PAST = new Date(Date.now() - 24 * 60 * 60 * 1000);

let students;
let attempts;
let promotions;
let certificates;
let academies;
let lastFilters;

beforeEach(() => {
  inApp = memoryTransport();
  mail = memoryTransport();
  whatsapp = memoryTransport();
  logged.length = 0;
  useTransports({ email: mail, whatsapp, in_app: inApp });
  students = new Map([
    [1, { id: 1, academy_id: 1, name: 'Asha', roll_no: 'R1', level: 0, status: 'active' }],
    [2, { id: 2, academy_id: 1, name: 'Bala', roll_no: 'R2', level: 3, status: 'active' }],
    [3, { id: 3, academy_id: 1, name: 'Chitra', roll_no: 'R3', level: 8, status: 'active' }],
    [9, { id: 9, academy_id: 2, name: 'Other', roll_no: 'R9', level: 1, status: 'active' }],
  ]);
  attempts = [
    { student_id: 1, assessment_id: 10, accuracy_percent: 90, score: 45, out_of: 50 },
    { student_id: 1, assessment_id: 11, accuracy_percent: 70, score: 35, out_of: 50 },
    { student_id: 2, assessment_id: 10, accuracy_percent: 40, score: 20, out_of: 0 },
  ];
  promotions = [];
  certificates = [];
  academies = {
    1: { name: 'Academy 1', status: 'active', plan_ends_at: FUTURE },
    2: { name: 'Academy 2', status: 'active', plan_ends_at: PAST },
  };
  lastFilters = null;
});

// The same rules as the SQL in models/academyPromote.model.js.
academyPromoteStore.list = async (academyId, f) => {
  lastFilters = f;
  return [...students.values()]
    .filter((s) => s.academy_id === academyId && s.status === 'active')
    .filter((s) => f.level === undefined || s.level === f.level)
    .map((s) => {
      const mine = attempts.filter(
        (a) => a.student_id === s.id && (!f.assessmentIds || f.assessmentIds.includes(a.assessment_id)),
      );
      const avg = mine.length ? mine.reduce((n, a) => n + a.accuracy_percent, 0) / mine.length : null;
      const papers = mine.filter((a) => a.out_of > 0);
      const mean = (key) =>
        papers.length ? String(papers.reduce((n, a) => n + a[key], 0) / papers.length) : null;
      return {
        ...s,
        avg_accuracy: avg === null ? null : String(avg),
        avg_score: mean('score'),
        avg_out_of: mean('out_of'),
        tests: mine.length,
      };
    })
    .filter(
      (s) =>
        f.minAccuracy === undefined || (s.avg_accuracy !== null && Number(s.avg_accuracy) >= f.minAccuracy),
    );
};
academyPromoteStore.tests = async (academyId) =>
  academyId === 1
    ? [{ id: 10, name: 'Week 1', levels: [0, 3], sent_at: new Date('2026-12-01T05:00:00Z') }]
    : [];
academyPromoteStore.promote = async (academyId, ids, reason) => {
  assertCan(academies[academyId], 'changeLevel');
  const rows = ids.map((id) => students.get(id)).filter((s) => s && s.academy_id === academyId);
  if (rows.length !== ids.length) throw new AppError(404, 'NOT_FOUND', 'No such student.');
  const atTop = rows.filter((s) => s.level >= 8);
  if (atTop.length)
    throw new AppError(409, 'TOP_LEVEL', `${atTop[0].name} is already at Level 8, the top level.`);
  const moved = rows.map((s) => {
    const from = s.level;
    promotions.push({ student_id: s.id, from_level: from, to_level: from + 1, note: reason });
    certificates.push({ promotion: promotions.length });
    s.level = from + 1;
    return { id: s.id, name: s.name, fromLevel: from, toLevel: from + 1 };
  });
  return { moved, tell: () => sendFamilyMessages(moved.map((m) => promotionMessage(academyId, m))) };
};
// The same rules as the SQL: active students only, one level if asked (#129).
academyPromoteStore.announcementAudience = async (academyId, level) => {
  assertCan(academies[academyId], 'sendAnnouncement');
  return [...students.values()].filter(
    (s) => s.academy_id === academyId && s.status === 'active' && (level === undefined || s.level === level),
  );
};
let lastMessageSearch;
notificationStore.familyMessageTriggers = async () => ['assessment_sent'];
notificationStore.familyMessages = async (academyId, f = {}) => {
  lastMessageSearch = f.search;
  const rows =
    academyId === 1
      ? [
          {
            id: 5,
            student_id: 1,
            student_name: 'Asha',
            trigger: 'assessment_sent',
            channel: 'whatsapp',
            recipient: '+919800000001',
            subject: 'Weekly 13',
            body: 'Asha has a new test, Weekly 13.',
            status: 'sent',
            created_at: new Date('2026-12-02T05:00:00Z'),
            sent_at: new Date('2026-12-02T05:00:05Z'),
          },
        ]
      : [];
  return { rows, older: null };
};
sessionLookups.academy = async () => new Date('2026-01-01T00:00:00Z');

const app = createApp();
const token = (academyId) =>
  `Bearer ${signToken({ sub: String(academyId), role: 'academy', academyId }, null)}`;
const get = (academyId, path) => request(app).get(path).set('Authorization', token(academyId));
const post = (academyId, body) =>
  request(app).post('/api/academy/promote').set('Authorization', token(academyId)).send(body);

test('the list shows each student with their average marks, tests and the filter choices', async () => {
  const res = await get(1, '/api/academy/promote');
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.data[0], {
    id: 1,
    name: 'Asha',
    rollNo: 'R1',
    level: 0,
    levelName: 'Pre-level',
    averageAccuracy: 80,
    averageScore: 40,
    averageOutOf: 50,
    tests: 2,
    canPromote: true,
  });
  assert.equal(res.body.data.find((s) => s.id === 3).canPromote, false);
  assert.deepEqual(res.body.tests, [
    { id: 10, name: 'Week 1', levels: [0, 3], sentAt: '2026-12-01T05:00:00.000Z' },
  ]);
});

test('filters: marks, several tests and one level reach the store', async () => {
  const res = await get(1, '/api/academy/promote?minAccuracy=50&assessmentIds=10,11&level=0');
  assert.equal(res.status, 200);
  assert.deepEqual(lastFilters, { level: 0, minAccuracy: 50, assessmentIds: [10, 11] });
  assert.deepEqual(
    res.body.data.map((s) => s.id),
    [1],
  );
});

test('the tests filter counts only the chosen tests', async () => {
  const res = await get(1, '/api/academy/promote?assessmentIds=11');
  assert.equal(res.body.data.find((s) => s.id === 1).averageAccuracy, 70);
  assert.equal(res.body.data.find((s) => s.id === 2).averageAccuracy, null);
  assert.equal(res.body.data.find((s) => s.id === 1).averageScore, 35);
});

test("marks out of the paper leave out a test whose paper isn't found", async () => {
  const res = await get(1, '/api/academy/promote');
  const bala = res.body.data.find((s) => s.id === 2);
  assert.equal(bala.averageAccuracy, 40, 'the % still counts it');
  assert.equal(bala.averageScore, null);
  assert.equal(bala.averageOutOf, null);
});

test('bad filters are refused with the field', async () => {
  for (const [q, field] of [
    ['minAccuracy=120', 'minAccuracy'],
    ['minAccuracy=abc', 'minAccuracy'],
    ['level=9', 'level'],
    ['assessmentIds=x', 'assessmentIds'],
  ]) {
    const res = await get(1, `/api/academy/promote?${q}`);
    assert.equal(res.status, 400, q);
    assert.equal(res.body.error.field, field, q);
  }
});

test('promote moves each ticked student up one level with a Promotion and a certificate', async () => {
  const res = await post(1, { studentIds: [1, 2], reason: 'Term 1 results' });
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.promoted, [
    { id: 1, name: 'Asha', fromLevel: 0, toLevel: 1, fromLevelName: 'Pre-level', toLevelName: 'Level 1' },
    { id: 2, name: 'Bala', fromLevel: 3, toLevel: 4, fromLevelName: 'Level 3', toLevelName: 'Level 4' },
  ]);
  assert.deepEqual(
    promotions.map((p) => [p.student_id, p.from_level, p.to_level, p.note]),
    [
      [1, 0, 1, 'Term 1 results'],
      [2, 3, 4, 'Term 1 results'],
    ],
  );
  assert.equal(certificates.length, 2);
});

test('promote tells each family in-app only, about the new level and the certificate (#99)', async () => {
  const res = await post(1, { studentIds: [1, 2], reason: 'Term 1' });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.deepEqual(
    logged.map((m) => [m.trigger, m.channel, m.studentId]),
    [
      ['promotion', 'in_app', 1],
      ['promotion', 'in_app', 2],
    ],
  );
  assert.equal(mail.sent.length, 0, 'no email');
  assert.equal(whatsapp.sent.length, 0, 'no WhatsApp');
  assert.equal(inApp.sent.length, 2);
  assert.match(inApp.sent[0].text, /^Asha has moved up to Level 1\.$/);
});

test('a student at Level 8 stops the promote and nothing changes', async () => {
  const res = await post(1, { studentIds: [1, 3], reason: 'Term 1' });
  assert.equal(res.status, 409);
  assert.equal(res.body.error.code, 'TOP_LEVEL');
  assert.equal(promotions.length, 0);
});

test('a reason is needed, and the students must be chosen', async () => {
  assert.equal((await post(1, { studentIds: [1], reason: '  ' })).body.error.field, 'reason');
  assert.equal((await post(1, { studentIds: [], reason: 'x' })).body.error.field, 'studentIds');
  assert.equal((await post(1, { studentIds: [1], reason: 'x'.repeat(301) })).body.error.code, 'TOO_LONG');
});

test('with an ended plan, promote is refused with the reason and offers Renew', async () => {
  students.set(8, { id: 8, academy_id: 2, name: 'Mine', roll_no: 'R8', level: 1, status: 'active' });
  const res = await post(2, { studentIds: [8], reason: 'Term 1' });
  assert.equal(res.status, 409);
  assert.equal(res.body.error.code, 'NOT_ACTIVE');
  assert.match(res.body.error.message, /promote students/);
  assert.deepEqual(res.body.error.offers, ['renew']);
});

test('another academy can neither see nor promote these students', async () => {
  const list = await get(2, '/api/academy/promote');
  assert.deepEqual(
    list.body.data.map((s) => s.id),
    [9],
  );
  assert.deepEqual(list.body.tests, []);
  academies[2].plan_ends_at = FUTURE;
  const res = await post(2, { studentIds: [1], reason: 'Not mine' });
  assert.equal(res.status, 404);
  assert.equal(students.get(1).level, 0);
  assert.deepEqual((await get(2, '/api/academy/promote/messages')).body.data, []);
});

test('the message log shows what was sent to families, with its words', async () => {
  const res = await get(1, '/api/academy/promote/messages');
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.data, [
    {
      id: 5,
      sendId: 5,
      studentId: 1,
      studentName: 'Asha',
      trigger: 'assessment_sent',
      triggerWords: 'Test sent',
      channel: 'whatsapp',
      channelWords: 'WhatsApp',
      recipient: '+919800000001',
      about: null,
      subject: 'Weekly 13', // the detail view shows the text the family got
      text: 'Asha has a new test, Weekly 13.',
      status: 'sent',
      error: null, // #116: the reason only when it failed
      seenAt: null,
      seenWords: null,
      createdAt: '2026-12-02T05:00:00.000Z',
      sentAt: '2026-12-02T05:00:05.000Z',
    },
  ]);
});

test('the Promote routes need an academy login', async () => {
  assert.equal((await request(app).get('/api/academy/promote')).status, 401);
});

test('search param reaches promote list and family messages routes with tenant isolation', async () => {
  const promoteRes = await get(1, '/api/academy/promote?search=Asha');
  assert.equal(promoteRes.status, 200);
  assert.equal(lastFilters.search, 'Asha');

  const msgRes = await get(1, '/api/academy/promote/messages?search=Asha');
  assert.equal(msgRes.status, 200);
  assert.equal(lastMessageSearch, 'Asha');

  assert.deepEqual((await get(2, '/api/academy/promote/messages?search=Asha')).body.data, []);
});

// ---- Announcements (#129) ----------------------------------------------------

const announce = (academyId, body) =>
  request(app).post('/api/academy/announcements').set('Authorization', token(academyId)).send(body);

test('an announcement goes in-app to every active family, trimmed and logged (#129)', async () => {
  students.set(4, { id: 4, academy_id: 1, name: 'Dev', roll_no: null, level: 3, status: 'waiting_approval' });
  const res = await announce(1, { text: '  Holiday on Friday.  ' });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  assert.deepEqual(res.body, { sent: 3, about: 'All families' });
  assert.deepEqual(
    inApp.sent.map((m) => [m.studentId, m.text]),
    [
      [1, 'Holiday on Friday.'],
      [2, 'Holiday on Friday.'],
      [3, 'Holiday on Friday.'],
    ],
    'Dev is waiting approval, so not yet a family; the other academy is never reached',
  );
  assert.ok(logged.every((e) => e.trigger === 'announcement' && e.about === 'All families'));
  assert.ok(logged.every((e) => e.academyId === 1));
  assert.equal(mail.sent.length + whatsapp.sent.length, 0, 'in-app only for now');
});

test('an announcement can go to one level only (#129)', async () => {
  const res = await announce(1, { text: 'Level 3 test on Monday.', level: 3 });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  assert.deepEqual(res.body, { sent: 1, about: 'Level 3' });
  assert.deepEqual(
    inApp.sent.map((m) => m.studentId),
    [2],
  );
});

test('the text is required and at most 500 characters (#129)', async () => {
  for (const [text, code] of [
    ['   ', 'REQUIRED'],
    [undefined, 'REQUIRED'],
    ['x'.repeat(501), 'TOO_LONG'],
  ]) {
    const res = await announce(1, { text });
    assert.equal(res.status, 400);
    assert.equal(res.body.error.code, code);
    assert.equal(res.body.error.field, 'text');
  }
  assert.equal((await announce(1, { text: 'x'.repeat(500) })).status, 201);
});

test('nobody to send to says so clearly (#129)', async () => {
  const res = await announce(1, { text: 'Hello', level: 5 });
  assert.equal(res.status, 409);
  assert.equal(res.body.error.code, 'NO_AUDIENCE');
  assert.equal(
    res.body.error.message,
    'You have no active students in Level 5, so there is nobody to send this to.',
  );
  assert.equal(inApp.sent.length, 0);
});

test('an expired plan cannot send an announcement (#129, D-26)', async () => {
  const res = await announce(2, { text: 'Hello' });
  assert.equal(res.status, 409);
  assert.equal(res.body.error.code, 'NOT_ACTIVE');
  assert.deepEqual(res.body.error.offers, ['renew']);
  assert.match(res.body.error.message, /can't send announcements/);
  assert.equal(inApp.sent.length, 0);
});

test('announcements are listed with the other messages, in their words (#129)', async () => {
  const before = notificationStore.familyMessages;
  const row = {
    id: 7,
    student_id: 1,
    student_name: 'Asha',
    trigger: 'announcement',
    channel: 'in_app',
    recipient: 'in_app',
    about: 'All families',
    status: 'sent',
    created_at: new Date('2026-12-22T05:00:00Z'),
    sent_at: new Date('2026-12-22T05:00:01Z'),
  };
  notificationStore.familyMessages = async () => ({ rows: [row], older: null });
  try {
    const res = await get(1, '/api/academy/promote/messages');
    const [shown] = res.body.data;
    assert.deepEqual([shown.triggerWords, shown.about], ['Announcement', 'All families']);
  } finally {
    notificationStore.familyMessages = before;
  }
});
