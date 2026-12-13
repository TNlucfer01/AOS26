// AOS26: Fast unit tests for M10 Competitions (#8, #12, #14, #15, #16).
import test from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../app.js';
import {
  computeAttemptDeadline,
  formatExamDetailsMessage,
  rankLevelAttempts,
  slotsForWindow,
  validateCompetitionInput,
} from '../services/competition.rules.js';

const app = createApp();

test('slotsForWindow builds whole-hour slots (#8)', () => {
  const slots = slotsForWindow(9, 12);
  assert.deepEqual(slots, [
    { hour: 9, label: '09:00–10:00' },
    { hour: 10, label: '10:00–11:00' },
    { hour: 11, label: '11:00–12:00' },
  ]);
  assert.deepEqual(slotsForWindow(12, 12), []);
});

test('validateCompetitionInput checks times, limits, and allows ₹0 fee (#8)', () => {
  const now = new Date('2026-12-10T08:00:00+05:30');
  const valid = validateCompetitionInput(
    {
      name: 'Winter Cup 2026',
      questionCount: 100,
      examDay: '2026-12-20',
      fromHour: 9,
      toHour: 21,
      timeLimitMinutes: 15,
      seats: 200,
      feePerStudentPaise: 0,
    },
    now,
  );
  assert.deepEqual(valid.errors, {});
  assert.equal(valid.value.feePerStudentPaise, 0);

  const bad = validateCompetitionInput(
    {
      name: '',
      questionCount: 0,
      examDay: '2026-12-09',
      fromHour: 15,
      toHour: 14,
      timeLimitMinutes: 61,
      seats: 0,
      feePerStudentPaise: -10,
    },
    now,
  );
  assert.ok(bad.errors.name);
  assert.ok(bad.errors.questionCount);
  assert.ok(bad.errors.toHour);
  assert.ok(bad.errors.timeLimitMinutes);
  assert.ok(bad.errors.seats);
  assert.ok(bad.errors.feePerStudentPaise);

  const past = validateCompetitionInput(
    {
      name: 'Past Cup',
      questionCount: 50,
      examDay: '2026-12-10',
      fromHour: 7,
      toHour: 10,
      timeLimitMinutes: 15,
      seats: 50,
      feePerStudentPaise: 10000,
    },
    now,
  );
  assert.ok(past.errors.fromHour);
});

test('computeAttemptDeadline caps at slotEndAt (#15)', () => {
  const deadline = computeAttemptDeadline({
    startedAt: '2026-12-20T10:50:00+05:30',
    timeLimitMinutes: 15,
    slotEndAt: '2026-12-20T11:00:00+05:30',
  });
  assert.equal(deadline.toISOString(), new Date('2026-12-20T11:00:00+05:30').toISOString());
});

test('rankLevelAttempts ranks by score, then time, with shared ranks and null for absent (#16)', () => {
  const ranks = rankLevelAttempts([
    { id: 1, score: 30, timeTakenSeconds: 400 },
    { id: 2, score: 30, timeTakenSeconds: 350 },
    { id: 3, score: 28, timeTakenSeconds: 500 },
    { id: 4, score: 28, timeTakenSeconds: 500 },
    { id: 5, score: 25, timeTakenSeconds: 300 },
    { id: 6, score: null, timeTakenSeconds: null },
  ]);
  assert.equal(ranks.get(2), 1);
  assert.equal(ranks.get(1), 2);
  assert.equal(ranks.get(3), 3);
  assert.equal(ranks.get(4), 3);
  assert.equal(ranks.get(5), 5);
  assert.equal(ranks.get(6), null);
});

test('formatExamDetailsMessage includes student, competition, date, slot, and Student app login (#12)', () => {
  const msg = formatExamDetailsMessage({
    studentName: 'Asha K.',
    competitionName: 'Winter Cup 2026',
    examDay: '2026-12-20',
    slot: 10,
  });
  assert.match(msg.subject, /Winter Cup 2026/);
  assert.match(msg.text, /Asha K\./);
  assert.match(msg.text, /2026-12-20/);
  assert.match(msg.text, /10:00–11:00/);
  assert.match(msg.text, /Student app/);
});

test('competition cron endpoint refuses calls without CRON_SECRET (#14)', async () => {
  const res = await request(app).post('/api/public/competitions/run');
  assert.ok([401, 404].includes(res.status));
});

test('owner competition routes require owner login (#8)', async () => {
  const res = await request(app).get('/api/owner/competitions');
  assert.equal(res.status, 401);
});
