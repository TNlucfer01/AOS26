// AOS26: Academy app Register students for a competition (app ticket #14).
// A pretend store stands in for Postgres, with the same seat rule as the
// SQL (the real lock is checked in db-academy-register.test.js).

import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../app.js';
import { signToken } from '../middlewares/auth.js';
import { competitionStore } from '../models/competition.model.js';
import { clock } from '../routes/competitions.routes.js';
import { sessionLookups } from '../services/session.service.js';
import { AppError } from '../utils/httpError.js';

const comp = (id, extra = {}) => ({
  id,
  public_code: `CMP-${id}`,
  name: `Cup ${id}`,
  exam_opens_at: '2027-01-20T03:30:00.000Z', // 09:00 IST
  exam_closes_at: '2027-01-20T15:30:00.000Z', // 21:00 IST
  time_limit_minutes: 15,
  fee_per_student_paise: 15000,
  seats: 4,
  status: 'registration_open',
  ...extra,
});

let competitions;
let students;
let registrations;

beforeEach(() => {
  competitions = [comp(1), comp(2, { fee_per_student_paise: 0 }), comp(3, { status: 'exam_live' })];
  students = [
    { id: 11, academy_id: 1, name: 'Anu', roll_no: 'R-11', level: 1, status: 'active' },
    { id: 12, academy_id: 1, name: 'Bala', roll_no: 'R-12', level: 2, status: 'active' },
    { id: 13, academy_id: 1, name: 'Chitra', roll_no: 'R-13', level: 2, status: 'active' },
    { id: 14, academy_id: 1, name: 'Kavin', roll_no: null, level: 0, status: 'waiting_approval' },
    { id: 21, academy_id: 2, name: 'Arun', roll_no: 'R-21', level: 1, status: 'active' },
  ];
  registrations = [{ id: 1, competition_id: 1, student_id: 11, academy_id: 1, slot: 9, paid: true }];
});

// The same rules as the SQL in models/competition.model.js.
// Like COMP_LIST_SQL, the competition comes with how many seats are taken.
competitionStore.findById = async (id) => {
  const c = competitions.find((x) => x.id === id);
  return c && { ...c, seats_used: registrations.filter((r) => r.competition_id === id).length };
};
competitionStore.findForAcademy = async (id, academyId) => {
  const c = await competitionStore.findById(id);
  const mine = registrations.filter((r) => r.competition_id === id && r.academy_id === academyId);
  return c && { ...c, my_count: mine.length, my_paid_count: mine.filter((r) => r.paid).length };
};
competitionStore.allStudentsOf = async (academyId, ids) =>
  ids.every((id) => students.some((s) => s.id === id && s.academy_id === academyId));
competitionStore.studentsForCompetition = async (academyId, competitionId) =>
  students
    .filter((s) => s.academy_id === academyId && s.status === 'active')
    .map((s) => ({
      ...s,
      registration_id:
        registrations.find((r) => r.student_id === s.id && r.competition_id === competitionId)?.id ?? null,
    }));
competitionStore.registerStudents = async (competitionId, entries) => {
  const c = competitions.find((x) => x.id === competitionId);
  if (c.status !== 'registration_open') {
    throw new AppError(409, 'NOT_OPEN', 'Registration is not open for this competition.');
  }
  const left = c.seats - registrations.filter((r) => r.competition_id === competitionId).length;
  if (entries.length > left) {
    throw new AppError(409, 'SEATS_FULL', `Only ${left} seats left.`, null, { seatsLeft: left });
  }
  const made = [];
  for (const e of entries) {
    const s = students.find((x) => x.id === e.studentId);
    if (!s || s.status !== 'active') throw new AppError(400, 'INVALID_STUDENT', 'Choose an active student.');
    if (registrations.some((r) => r.competition_id === competitionId && r.student_id === s.id)) {
      throw new AppError(409, 'ALREADY_REGISTERED', 'One of the chosen students is already registered.');
    }
    made.push({
      id: registrations.length + made.length + 1,
      student_id: s.id,
      slot: e.slot,
      paid: c.fee_per_student_paise === 0,
    });
  }
  registrations.push(...made.map((m) => ({ ...m, competition_id: competitionId, academy_id: 1 })));
  return made;
};
// At fee 0 the controller sends exam details for the new entries; none here.
competitionStore.listRegistrations = async () => [];
clock.tick = async () => {};
sessionLookups.academy = async () => new Date('2026-01-01T00:00:00Z');

const app = createApp();
const auth = (req, academyId) =>
  req.set(
    'Authorization',
    `Bearer ${signToken({ sub: String(academyId), role: 'academy', academyId }, null)}`,
  );
const register = (academyId, competitionId, registrations) =>
  auth(request(app).post(`/api/academy/competitions/${competitionId}/registrations`), academyId).send({
    registrations,
  });
const studentsFor = (academyId, competitionId, query = '') =>
  auth(request(app).get(`/api/academy/competitions/${competitionId}/students${query}`), academyId);

test('the student list marks who is already registered, so the app greys them out', async () => {
  const res = await studentsFor(1, 1);
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.deepEqual(
    res.body.students.map((s) => [s.name, s.levelName, s.registered]),
    [
      ['Anu', 'Level 1', true],
      ['Bala', 'Level 2', false],
      ['Chitra', 'Level 2', false],
    ],
    'only active students; Kavin is waiting approval',
  );
  assert.equal(res.body.levelChoices.length, 9);
  assert.equal(res.body.competition.seatsLeft, 3);
  assert.equal(res.body.competition.myCount, 1, 'Anu is registered already');
});

test('the level filter keeps one level', async () => {
  const res = await studentsFor(1, 1, '?level=2');
  assert.deepEqual(
    res.body.students.map((s) => s.name),
    ['Bala', 'Chitra'],
  );
});

test('register saves every entry with its slot, unpaid, and says what Pay would cost', async () => {
  const res = await register(1, 1, [
    { studentId: 12, slot: 10 },
    { studentId: 13, slot: 14 },
  ]);
  assert.equal(res.status, 201, JSON.stringify(res.body));
  assert.equal(res.body.count, 2);
  assert.equal(res.body.free, false);
  assert.equal(res.body.totalPaise, 30000, 'fee x count');
  assert.equal(res.body.unpaidNote, 'Unpaid students are removed when the first exam starts.');
  assert.deepEqual(
    registrations.filter((r) => r.competition_id === 1).map((r) => [r.student_id, r.slot, r.paid]),
    [
      [11, 9, true],
      [12, 10, false],
      [13, 14, false],
    ],
  );
});

test('fee 0 registers as paid, with no payment step', async () => {
  const res = await register(1, 2, [{ studentId: 12, slot: 9 }]);
  assert.equal(res.status, 201);
  assert.equal(res.body.free, true);
  assert.equal(res.body.totalPaise, 0);
  assert.equal(res.body.unpaidNote, null);
  assert.deepEqual(res.body.registrations, [{ id: 2, paid: true }]);
});

test('when seats run out, the answer says how many are left', async () => {
  competitions[0].seats = 2;
  const res = await register(1, 1, [
    { studentId: 12, slot: 9 },
    { studentId: 13, slot: 9 },
  ]);
  assert.equal(res.status, 409);
  assert.equal(res.body.error.code, 'SEATS_FULL');
  assert.equal(res.body.error.seatsLeft, 1);
  assert.equal(registrations.length, 1, 'nothing saved');
});

test('a slot outside 9 am to 9 pm is refused', async () => {
  const res = await register(1, 1, [{ studentId: 12, slot: 21 }]);
  assert.equal(res.status, 400);
  assert.equal(res.body.error.field, 'slot');
});

test('the same student twice is refused', async () => {
  const res = await register(1, 1, [
    { studentId: 12, slot: 9 },
    { studentId: 12, slot: 10 },
  ]);
  assert.equal(res.status, 400);
  assert.equal(res.body.error.code, 'INVALID');
});

test('after registration closes, register is refused in words', async () => {
  const res = await register(1, 3, [{ studentId: 12, slot: 9 }]);
  assert.equal(res.status, 409);
  assert.equal(res.body.error.code, 'NOT_OPEN');
});

test("tenant isolation: another academy can't register or list these students", async () => {
  const res = await register(2, 1, [{ studentId: 12, slot: 9 }]);
  assert.equal(res.status, 403);
  const list = await studentsFor(2, 1);
  assert.deepEqual(
    list.body.students.map((s) => s.name),
    ['Arun'],
  );
});
