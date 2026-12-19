// AOS26: Academy app Competitions list and my registrations (app ticket #13).
// Pretend store rows stand in for Postgres; the clock is switched off.

import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../app.js';
import { signToken } from '../middlewares/auth.js';
import { competitionStore } from '../models/competition.model.js';
import { clock } from '../routes/competitions.routes.js';
import { sessionLookups } from '../services/session.service.js';

const OPENS = '2027-01-20T03:30:00.000Z'; // 09:00 IST
const CLOSES = '2027-01-20T15:30:00.000Z'; // 21:00 IST

let competitions;
let registrations;

const comp = (id, status, extra = {}) => ({
  id,
  public_code: `CMP-${id}`,
  name: `Cup ${id}`,
  description: null,
  exam_opens_at: OPENS,
  exam_closes_at: CLOSES,
  time_limit_minutes: 15,
  question_count: 100,
  fee_per_student_paise: 15000,
  seats: 10,
  status,
  results_released_at: null,
  ...extra,
});

const reg = (id, competitionId, academyId, studentId, paid, slot = 9) => ({
  id,
  competition_id: competitionId,
  academy_id: academyId,
  student_id: studentId,
  student_name: `Student ${studentId}`,
  roll_no: `R-${studentId}`,
  level: 2,
  slot,
  paid,
  registered_at: '2027-01-02T10:00:00.000Z',
});

beforeEach(() => {
  competitions = [
    comp(1, 'registration_open'),
    comp(2, 'results_released'),
    comp(3, 'draft'),
    comp(4, 'marked'),
  ];
  registrations = [
    reg(1, 1, 1, 11, true),
    reg(2, 1, 1, 12, false, 10),
    reg(3, 1, 2, 21, true),
    reg(4, 2, 1, 11, true),
    reg(5, 4, 2, 21, true), // only academy 2 is in Cup 4
  ];
});

// The same rules as the SQL in models/competition.model.js.
competitionStore.listForAcademy = async (academyId) =>
  competitions
    .filter(
      (c) =>
        c.status === 'registration_open' ||
        (c.status !== 'draft' &&
          registrations.some((r) => r.competition_id === c.id && r.academy_id === academyId)),
    )
    .map((c) => {
      const all = registrations.filter((r) => r.competition_id === c.id);
      const mine = all.filter((r) => r.academy_id === academyId);
      return {
        ...c,
        seats_used: all.length,
        my_count: mine.length,
        my_paid_count: mine.filter((r) => r.paid).length,
      };
    });
competitionStore.findById = async (id) => competitions.find((c) => c.id === id);
competitionStore.listRegistrations = async (competitionId, f = {}) =>
  registrations.filter(
    (r) => r.competition_id === competitionId && (!f.academyId || r.academy_id === f.academyId),
  );
clock.tick = async () => {};
sessionLookups.academy = async () => new Date('2026-01-01T00:00:00Z');

const app = createApp();
const get = (academyId, path) =>
  request(app)
    .get(`/api/academy${path}`)
    .set(
      'Authorization',
      `Bearer ${signToken({ sub: String(academyId), role: 'academy', academyId }, null)}`,
    );

test('the list shows open competitions and later ones this academy is in', async () => {
  const res = await get(1, '/competitions');
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.deepEqual(
    res.body.competitions.map((c) => [c.id, c.statusWords]),
    [
      [1, 'Registration'],
      [2, 'Results out'],
    ],
  );
  const cup = res.body.competitions[0];
  assert.equal(cup.examDay, '2027-01-20');
  assert.equal(cup.feePerStudentPaise, 15000);
  assert.equal(cup.seatsLeft, 7, 'seats left counts every academy');
  assert.equal(cup.canRegister, true);
  assert.deepEqual([cup.myCount, cup.myPaidCount, cup.myUnpaidCount], [2, 1, 1]);
  assert.equal(cup.slots.length, 12, '9 am to 9 pm, one hour each');
});

test("the list never carries another academy's counts or money", async () => {
  const res = await get(1, '/competitions');
  for (const c of res.body.competitions) {
    for (const key of ['receivedPaise', 'paidCount', 'unpaidCount', 'satCount', 'insideCount']) {
      assert.equal(c[key], undefined, key);
    }
  }
});

test('my registrations: only this academy, with paid or unpaid and the slot', async () => {
  const res = await get(1, '/competitions/1/registrations');
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.deepEqual(
    res.body.registrations.map((r) => [r.studentName, r.paidWords, r.slotLabel, r.levelName]),
    [
      ['Student 11', 'Paid', '09:00–10:00', 'Level 2'],
      ['Student 12', 'Not paid', '10:00–11:00', 'Level 2'],
    ],
  );
  assert.equal(res.body.competition.myCount, 2);
  assert.equal(res.body.unpaidNote, 'Unpaid entries are removed when the first slot opens.');
});

test("tenant isolation: another academy's token sees only its own entries", async () => {
  const res = await get(2, '/competitions/1/registrations');
  assert.equal(res.status, 200);
  assert.deepEqual(
    res.body.registrations.map((r) => r.studentName),
    ['Student 21'],
  );
  const list = await get(2, '/competitions');
  assert.deepEqual(
    list.body.competitions.map((c) => c.id),
    [1, 4],
  );
});

test('a competition this academy is not in shows an empty list, and no note', async () => {
  competitions.push(comp(5, 'registration_open'));
  const res = await get(1, '/competitions/5/registrations');
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.registrations, []);
  assert.equal(res.body.competition.myCount, 0);
  assert.equal(res.body.unpaidNote, null);
});

test('a draft or missing competition is not found', async () => {
  assert.equal((await get(1, '/competitions/3/registrations')).status, 404);
  assert.equal((await get(1, '/competitions/99/registrations')).status, 404);
});

test('competitions keep working with an expired plan (D-64): no standing check', async () => {
  // The routes never look up the plan, so an expired academy gets the same answer.
  const res = await get(1, '/competitions');
  assert.equal(res.status, 200);
});

test('an owner token is refused', async () => {
  const res = await request(app)
    .get('/api/academy/competitions')
    .set('Authorization', `Bearer ${signToken({ sub: '1', role: 'owner' }, null)}`);
  assert.equal(res.status, 403);
});
