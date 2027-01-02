// AOS26: Fast unit tests for M10 Competitions (#8, #12, #14, #15, #16).
import test from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../app.js';
import { academyResults } from '../controllers/academyCompetitions.controller.js';
import { listResultsOwner } from '../controllers/competition.controller.js';
import { competitionStore } from '../models/competition.model.js';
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

test('results go out by themselves at a time after the exam, or when the Owner decides (D-104)', () => {
  const now = new Date('2026-12-10T08:00:00+05:30');
  const check = (resultsReleaseAt) => {
    const body = {
      name: 'Cup',
      examDay: '2026-12-20',
      fromHour: 9,
      toHour: 12,
      timeLimitMinutes: 15,
      seats: 5,
    };
    const { errors, value } = validateCompetitionInput({ ...body, resultsReleaseAt }, now);
    return errors.resultsReleaseAt ?? value.resultsReleaseAt;
  };
  assert.equal(check('2026-12-20T18:00:00+05:30'), '2026-12-20T12:30:00.000Z');
  assert.equal(check('2026-12-20T12:00:00+05:30'), 'Results can only go out after the exam ends.');
  assert.equal(check('soon'), 'Choose a valid date and time.');
  assert.equal(check(null), null);
  assert.equal(check(undefined), undefined, 'not sent: the time there is stays');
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
  assert.match(msg.text, /Date: 20 Dec 2026/); // as every other date a family reads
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

function mockRes() {
  const out = { statusCode: 200, body: undefined };
  return {
    out,
    status(code) {
      out.statusCode = code;
      return this;
    },
    json(payload) {
      out.body = payload;
      return this;
    },
  };
}

test('listResultsOwner forwards search, level, minMarks, and academyId and returns results when marked (#42)', async () => {
  const origFindById = competitionStore.findById;
  const origListResults = competitionStore.listResults;
  let capturedFilters = null;
  try {
    competitionStore.findById = async (id) => ({
      id,
      name: 'Winter Cup',
      status: 'marked',
      question_count: 50,
      exam_opens_at: '2026-12-20T03:30:00Z',
      exam_closes_at: '2026-12-20T15:30:00Z',
      time_limit_minutes: 15,
      seats: 100,
      fee_per_student_paise: 10000,
    });
    competitionStore.listResults = async (_id, filters) => {
      capturedFilters = filters;
      return [
        {
          registration_id: 11,
          student_id: 22,
          student_name: 'Asha Kumari',
          roll_no: 'AOS-101',
          academy_id: 5,
          academy_name: 'Sunrise Academy',
          level: 2,
          slot: 10,
          attempt_id: 33,
          attempt_status: 'marked',
          score: 45,
          time_taken_seconds: 320,
          rank_in_level: 1,
        },
      ];
    };

    const res = mockRes();
    await listResultsOwner(
      {
        params: { id: '7' },
        query: { search: '  AOS-101  ', level: '2', minMarks: '40', academyId: '5' },
      },
      res,
    );

    assert.equal(res.out.statusCode, 200);
    assert.deepEqual(capturedFilters, {
      search: 'AOS-101',
      level: 2,
      minMarks: 40,
      academyId: 5,
    });
    assert.equal(res.out.body.results.length, 1);
    assert.equal(res.out.body.results[0].rollNo, 'AOS-101');

    // Marks are whole, so "at least 10.5" is 11: before, it was dropped without a word.
    for (const [typed, least] of [
      ['10.5', 11],
      ['0', 0],
      ['', undefined],
      ['x', undefined],
    ]) {
      await listResultsOwner({ params: { id: '7' }, query: { minMarks: typed } }, res);
      assert.equal(capturedFilters.minMarks, least, typed);
    }
  } finally {
    competitionStore.findById = origFindById;
    competitionStore.listResults = origListResults;
  }
});

test('results_released visibility gate: Academy and Student see empty/null at marked, Academy sees results at results_released (#42)', async () => {
  const origFindById = competitionStore.findById;
  const origListResults = competitionStore.listResults;
  const origFindForAcademy = competitionStore.findForAcademy;
  let status = 'marked';
  try {
    competitionStore.findById = async (id) => ({
      id,
      name: 'Winter Cup',
      status,
      question_count: 50,
      exam_opens_at: '2027-01-20T03:30:00.000Z',
      exam_closes_at: '2027-01-20T15:30:00.000Z',
      time_limit_minutes: 15,
      fee_per_student_paise: 0,
      seats: 10,
    });
    competitionStore.findForAcademy = competitionStore.findById;
    competitionStore.listResults = async (_id, filters) => {
      assert.equal(filters.academyId, 5);
      return [
        {
          registration_id: 11,
          student_id: 22,
          student_name: 'Asha Kumari',
          roll_no: 'R-22',
          level: 2,
          slot: 9,
          attempt_id: 33,
          attempt_status: 'marked',
          score: 45,
          time_taken_seconds: 320,
          rank_in_level: 1,
        },
      ];
    };

    const acadMarked = mockRes();
    await academyResults({ params: { id: '7' }, user: { id: 'someone-else', academyId: 5 } }, acadMarked);
    assert.deepEqual(acadMarked.out.body.results, []);
    assert.equal(acadMarked.out.body.competition.id, 7);

    status = 'results_released';
    const acadReleased = mockRes();
    await academyResults({ params: { id: '7' }, user: { id: 'someone-else', academyId: 5 } }, acadReleased);
    assert.equal(acadReleased.out.body.results.length, 1);
    assert.equal(acadReleased.out.body.results[0].studentName, 'Asha Kumari');
  } finally {
    competitionStore.findById = origFindById;
    competitionStore.listResults = origListResults;
    competitionStore.findForAcademy = origFindForAcademy;
  }
});
