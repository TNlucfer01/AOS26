// AOS26: Academy app Create an assessment as a draft (app ticket #16).
// The rules are pure (services/academy.assessment.js); the routes run on a
// pretend store that keeps the real standing rule (makeAssessment, D-26).

import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../app.js';
import { signToken } from '../middlewares/auth.js';
import { academyAssessmentStore } from '../models/academyAssessment.model.js';
import { levelMixes, nextTestName, usualMix, validateDraft } from '../services/academy.assessment.js';
import { assertCan } from '../services/academy.standing.js';
import { sessionLookups } from '../services/session.service.js';
import { AppError } from '../utils/httpError.js';

const FUTURE = new Date(Date.now() + 30 * 864e5);
const PAST = new Date(Date.now() - 864e5);
const ENDS = new Date(Date.now() + 2 * 864e5).toISOString();

// Level 2's bank has add/sub only; Level 5's has all three types.
const BANK = [
  { level: 2, add_sub: 300, multiply: 0, divide: 0 },
  { level: 5, add_sub: 120, multiply: 40, divide: 40 },
];

test('a name for the next test: the number after the last one, never a used one (D-107)', () => {
  assert.equal(nextTestName([]), 'Test 1');
  assert.equal(nextTestName(['Weekly 14', 'Weekly 13']), 'Weekly 15');
  assert.equal(nextTestName(['Weekly 14', 'weekly 15', 'Weekly 13']), 'Weekly 16');
  assert.equal(nextTestName(['Diwali test', 'Test 3']), 'Test 4');
  assert.equal(nextTestName(['Level 2', 'Warm up']), 'Test 3', 'not a Level up');
  assert.equal(nextTestName(['Holidays 2026']), 'Test 2', 'a year is not a count');
});

test('the usual mix is the bank share of a 100-question paper, adding up to 100', () => {
  assert.deepEqual(usualMix({ add_sub: 120, multiply: 40, divide: 40 }).mix, {
    add_sub: 60,
    multiply: 20,
    divide: 20,
  });
  assert.deepEqual(usualMix({ add_sub: 1, multiply: 1, divide: 1 }).mix, {
    add_sub: 34,
    multiply: 33,
    divide: 33,
  });
  const only = usualMix({ add_sub: 300 });
  assert.deepEqual(only.mix, { add_sub: 100, multiply: 0, divide: 0 });
  assert.deepEqual(only.types, ['add_sub'], 'multiply and divide are not offered');
});

test('every level is listed, with the types it offers', () => {
  const levels = levelMixes(BANK);
  assert.equal(levels.length, 9);
  const l2 = levels.find((l) => l.level === 2);
  assert.deepEqual(l2.types, ['addSub']);
  assert.deepEqual(levels.find((l) => l.level === 5).usualMix, { addSub: 60, multiply: 20, divide: 20 });
  assert.deepEqual(levels.find((l) => l.level === 0).types, [], 'an empty bank offers nothing');
});

test('validateDraft keeps one set of counts per picked level and refuses impossible types', () => {
  const bankByLevel = Object.fromEntries(BANK.map((r) => [r.level, r]));
  const studentLevels = new Map([
    [1, 2],
    [2, 5],
  ]);
  const ok = validateDraft(
    {
      name: ' Weekly 14 ',
      endsAt: ENDS,
      studentIds: [1, 2, 2],
      countsByLevel: { 2: { addSub: 20 }, 5: { addSub: 12, multiply: 4, divide: 4 } },
    },
    { bankByLevel, studentLevels },
  );
  assert.deepEqual(ok.errors, {});
  assert.equal(ok.value.name, 'Weekly 14');
  assert.equal(ok.value.timeLimitMinutes, 10, 'one time limit for everyone, 10 minutes by default');
  assert.deepEqual(ok.value.studentIds, [1, 2]);
  assert.deepEqual(ok.value.levels, [2, 5]);
  assert.deepEqual(ok.value.countsByLevel[2], { add_sub: 20, multiply: 0, divide: 0 });
  assert.deepEqual(ok.value.questionCounts, { add_sub: 20, multiply: 0, divide: 0 }, 'the longest paper');

  const bad = validateDraft(
    {
      name: '',
      endsAt: PAST.toISOString(),
      timeLimitMinutes: 0,
      studentIds: [1],
      countsByLevel: { 2: { multiply: 5 } },
    },
    { bankByLevel, studentLevels },
  );
  assert.ok(bad.errors.name);
  assert.ok(bad.errors.endsAt);
  assert.ok(bad.errors.timeLimitMinutes);
  assert.equal(bad.errors['countsByLevel.2.multiply'], 'Level 2 has no multiply questions.');
});

// ---- Routes -----------------------------------------------------------------

let academies;
let students;
let assessments;
let picks;

beforeEach(() => {
  academies = {
    1: { name: 'Academy 1', status: 'active', plan_ends_at: FUTURE, credits_total: 500, credits_used: 120 },
    2: { name: 'Academy 2', status: 'active', plan_ends_at: PAST, credits_total: 100, credits_used: 0 },
  };
  students = [
    { id: 1, academy_id: 1, name: 'Asha', roll_no: 'R-1', level: 2, status: 'active' },
    { id: 2, academy_id: 1, name: 'Karthik', roll_no: 'R-2', level: 5, status: 'active' },
    { id: 3, academy_id: 1, name: 'Kavin', roll_no: null, level: 2, status: 'waiting_approval' },
    { id: 9, academy_id: 2, name: 'Arun', roll_no: 'R-9', level: 2, status: 'active' },
  ];
  assessments = [
    {
      id: 40,
      academy_id: 1,
      public_code: 'AST-1',
      name: 'Weekly 13',
      status: 'closed',
      levels: [2],
      time_limit_minutes: 10,
    },
    {
      id: 41,
      academy_id: 2,
      public_code: 'AST-2',
      name: 'Theirs',
      status: 'draft',
      levels: [2],
      time_limit_minutes: 10,
    },
  ];
  picks = new Map([[41, [9]]]);
});

// The same rules as the SQL in models/academyAssessment.model.js.
const own = (academyId, id) => assessments.find((a) => a.id === id && a.academy_id === academyId);
academyAssessmentStore.list = async (academyId) =>
  assessments
    .filter((a) => a.academy_id === academyId)
    .map((a) => ({ ...a, student_count: (picks.get(a.id) ?? []).length, took_count: 0 }));
academyAssessmentStore.formFacts = async (academyId) => ({
  academy: academies[academyId],
  students: students.filter((s) => s.academy_id === academyId && s.status === 'active'),
  levelCounts: BANK,
});
academyAssessmentStore.find = async (academyId, id) => {
  const a = own(academyId, id);
  if (!a) return null;
  return {
    ...a,
    student_count: (picks.get(id) ?? []).length,
    took_count: 0,
    students: (picks.get(id) ?? []).map((sid) => students.find((s) => s.id === sid)),
  };
};
academyAssessmentStore.saveDraft = async (academyId, id, d) => {
  assertCan(academies[academyId], 'makeAssessment');
  if (id != null) {
    const a = own(academyId, id);
    if (!a) throw new AppError(404, 'NOT_FOUND', 'No such test.');
    if (a.status !== 'draft') throw new AppError(409, 'NOT_DRAFT', 'This test has been sent.');
  }
  const row = {
    id: id ?? 50 + assessments.length,
    academy_id: academyId,
    public_code: 'AST-NEW',
    name: d.name,
    status: 'draft',
    levels: d.levels,
    time_limit_minutes: d.timeLimitMinutes,
    ends_at: d.endsAt,
    counts_by_level: d.countsByLevel,
    created_at: new Date(),
  };
  assessments = assessments.filter((a) => a.id !== row.id).concat(row);
  picks.set(row.id, d.studentIds);
  return row.id;
};
academyAssessmentStore.tick = async () => {};
sessionLookups.academy = async () => new Date('2026-01-01T00:00:00Z');

const app = createApp();
const as = (req, academyId) =>
  req.set(
    'Authorization',
    `Bearer ${signToken({ sub: String(academyId), role: 'academy', academyId }, null)}`,
  );
const draft = (extra = {}) => ({
  name: 'Weekly 14',
  timeLimitMinutes: 12,
  endsAt: ENDS,
  studentIds: [1, 2],
  countsByLevel: { 2: { addSub: 20 }, 5: { addSub: 12, multiply: 4, divide: 4 } },
  ...extra,
});

test("the form gives credits left, active students and each level's mix, never questions", async () => {
  const res = await as(request(app).get('/api/academy/assessments/new'), 1);
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.creditsLeft, 380);
  assert.equal(res.body.defaults.timeLimitMinutes, 10);
  assert.deepEqual(
    res.body.students.map((s) => [s.name, s.levelName]),
    [
      ['Asha', 'Level 2'],
      ['Karthik', 'Level 5'],
    ],
  );
  assert.equal(res.body.levels.find((l) => l.level === 5).usualMix.multiply, 20);
  assert.doesNotMatch(JSON.stringify(res.body), /numbers|answer/, 'no question text');
});

test('save as draft keeps name, time limit, end time, students and counts per level', async () => {
  const res = await as(request(app).post('/api/academy/assessments'), 1).send(draft());
  assert.equal(res.status, 201, JSON.stringify(res.body));
  const a = res.body.assessment;
  assert.deepEqual(
    [a.name, a.status, a.statusWords, a.timeLimitMinutes],
    ['Weekly 14', 'draft', 'Draft', 12],
  );
  assert.equal(a.endsAt, ENDS);
  assert.deepEqual(a.levelNames, ['Level 2', 'Level 5']);
  assert.deepEqual(a.countsByLevel['5'], { addSub: 12, multiply: 4, divide: 4 });
  assert.deepEqual(picks.get(a.id), [1, 2]);

  const back = await as(request(app).get(`/api/academy/assessments/${a.id}`), 1);
  assert.deepEqual(
    back.body.assessment.students.map((s) => s.name),
    ['Asha', 'Karthik'],
  );
  assert.doesNotMatch(JSON.stringify(back.body), /numbers|"answer"/);
});

test('a draft can be changed', async () => {
  const made = await as(request(app).post('/api/academy/assessments'), 1).send(draft());
  const res = await as(request(app).put(`/api/academy/assessments/${made.body.assessment.id}`), 1).send(
    draft({ name: 'Weekly 14b', studentIds: [1], countsByLevel: { 2: { addSub: 25 } } }),
  );
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.assessment.name, 'Weekly 14b');
  assert.deepEqual(res.body.assessment.levels, [2]);
});

test('a type the level has no questions for is refused', async () => {
  const res = await as(request(app).post('/api/academy/assessments'), 1).send(
    draft({ countsByLevel: { 2: { addSub: 10, divide: 5 }, 5: { addSub: 10 } } }),
  );
  assert.equal(res.status, 400);
  assert.equal(res.body.error.field, 'countsByLevel.2.divide');
  assert.equal(res.body.error.message, 'Level 2 has no divide questions.');
});

test('a student waiting approval, or of another academy, is refused', async () => {
  for (const ids of [[3], [9]]) {
    const res = await as(request(app).post('/api/academy/assessments'), 1).send(draft({ studentIds: ids }));
    assert.equal(res.status, 400);
    assert.equal(res.body.error.field, 'studentIds');
  }
});

test("with an expired plan, the server's reason comes with Renew", async () => {
  const res = await as(request(app).post('/api/academy/assessments'), 2).send(
    draft({ studentIds: [9], countsByLevel: { 2: { addSub: 10 } } }),
  );
  assert.equal(res.status, 409, JSON.stringify(res.body));
  assert.equal(res.body.error.code, 'NOT_ACTIVE');
  assert.deepEqual(res.body.error.offers, ['renew']);
  assert.match(res.body.error.message, /can't make tests/);
});

test('the list shows drafts, running and closed, only for this academy', async () => {
  await as(request(app).post('/api/academy/assessments'), 1).send(draft());
  const res = await as(request(app).get('/api/academy/assessments'), 1);
  assert.deepEqual(
    res.body.assessments.map((a) => [a.name, a.statusWords]),
    [
      ['Weekly 13', 'Ended'],
      ['Weekly 14', 'Draft'],
    ],
  );
});

test('the list sends a count for each status chip, for this academy only (#125)', async () => {
  await as(request(app).post('/api/academy/assessments'), 1).send(draft());
  const res = await as(request(app).get('/api/academy/assessments'), 1);
  assert.deepEqual(res.body.statusChoices, [
    { value: 'sent', words: 'Running', count: 0 },
    { value: 'draft', words: 'Drafts', count: 1 },
    { value: 'closed', words: 'Ended', count: 1 },
  ]);
  // The rows are still there as before, so an older app keeps working.
  assert.equal(res.body.assessments.length, 2);
});

test('an academy with no assessments gets each status with count 0 (#125)', async () => {
  assessments = [];
  const res = await as(request(app).get('/api/academy/assessments'), 1);
  assert.equal(res.status, 200);
  assert.deepEqual(
    res.body.statusChoices.map((c) => [c.words, c.count]),
    [
      ['Running', 0],
      ['Drafts', 0],
      ['Ended', 0],
    ],
  );
});

test("tenant isolation: another academy's draft can't be read or changed", async () => {
  assert.equal((await as(request(app).get('/api/academy/assessments/41'), 1)).status, 404);
  const res = await as(request(app).put('/api/academy/assessments/41'), 1).send(draft());
  assert.equal(res.status, 404);
});

test('a sent assessment can no longer be changed as a draft', async () => {
  assessments.push({
    id: 60,
    academy_id: 1,
    public_code: 'AST-6',
    name: 'Running',
    status: 'sent',
    levels: [2],
    time_limit_minutes: 10,
  });
  const res = await as(request(app).put('/api/academy/assessments/60'), 1).send(draft());
  assert.equal(res.status, 409);
  assert.equal(res.body.error.code, 'NOT_DRAFT');
});
