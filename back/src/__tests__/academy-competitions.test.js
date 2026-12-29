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

/** The best ranked paid entry, once results are out (the SQL's LATERAL join). */
function bestOf(c, mine) {
  if (c.status !== 'results_released') return {};
  const ranked = mine.filter((r) => r.paid && r.rank_in_level != null);
  ranked.sort((a, b) => a.rank_in_level - b.rank_in_level);
  const best = ranked[0];
  return best
    ? { my_best_name: best.student_name, my_best_rank: best.rank_in_level, my_best_level: best.level }
    : {};
}

// The same rules as the SQL in models/competition.model.js.
const asSeenBy = (academyId) => (c) => {
  const all = registrations.filter((r) => r.competition_id === c.id);
  const mine = all.filter((r) => r.academy_id === academyId);
  return {
    ...c,
    seats_used: all.length,
    my_count: mine.length,
    my_paid_count: mine.filter((r) => r.paid).length,
    my_sat_count: mine.filter((r) => r.paid && r.rank_in_level !== undefined).length,
    ...bestOf(c, mine),
  };
};
competitionStore.listForAcademy = async (academyId) =>
  competitions
    .filter(
      (c) =>
        c.status === 'registration_open' ||
        (c.status !== 'draft' &&
          registrations.some((r) => r.competition_id === c.id && r.academy_id === academyId)),
    )
    .map(asSeenBy(academyId));
competitionStore.findForAcademy = async (id, academyId) =>
  competitions.filter((c) => c.id === id && c.status !== 'draft').map(asSeenBy(academyId))[0];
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

test('each card gets its extra line: registration closes, results due, or how my students did', async () => {
  competitions[1].results_release_at = '2027-01-22T04:30:00.000Z';
  registrations[3].rank_in_level = 3; // Student 11 sat Cup 2 and came 3rd
  registrations.push({ ...reg(6, 2, 1, 13, true), rank_in_level: 5 }); // Student 13 came 5th
  registrations.push(reg(7, 2, 1, 14, true)); // Student 14 did not sit
  competitions.push(comp(6, 'marked', { results_release_at: '2027-01-25T04:30:00.000Z' }));
  registrations.push(reg(8, 6, 1, 11, true));

  const res = await get(1, '/competitions');
  assert.equal(res.status, 200, JSON.stringify(res.body));
  const byId = Object.fromEntries(res.body.competitions.map((c) => [c.id, c]));

  assert.equal(byId[1].registrationClosesAt, OPENS, 'registration closes when the first slot opens');
  assert.equal(byId[1].resultsDueAt, null);
  assert.equal(byId[1].myBest, null);

  assert.equal(byId[2].registrationClosesAt, null);
  assert.equal(byId[2].resultsDueAt, null, 'results are already out');
  assert.equal(byId[2].mySatCount, 2);
  assert.deepEqual(byId[2].myBest, { studentName: 'Student 11', rank: 3, level: 2, levelName: 'Level 2' });

  assert.equal(byId[6].resultsDueAt, '2027-01-25T04:30:00.000Z');
  assert.equal(byId[6].myBest, null, 'no best before results are out');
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
  assert.equal(res.body.unpaidNote, 'Unpaid students are removed when the first exam starts.');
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

test('academy results returns competition, summary, and rows once released', async () => {
  let results;
  competitionStore.listResults = async (competitionId, f = {}) =>
    results.filter(
      (r) => r.competition_id === competitionId && (!f.academyId || r.academy_id === f.academyId),
    );
  results = [
    {
      competition_id: 2,
      registration_id: 4,
      student_id: 11,
      academy_id: 1,
      level: 2,
      slot: 9,
      student_name: 'Student 11',
      roll_no: 'R-11',
      attempt_id: 101,
      score: 48,
      paper_length: 50,
      time_taken_seconds: 320,
      rank_in_level: 1,
    },
    {
      competition_id: 2,
      registration_id: 6,
      student_id: 13,
      academy_id: 1,
      level: 2,
      slot: 10,
      student_name: 'Student 13',
      roll_no: 'R-13',
      attempt_id: null,
      score: null,
      paper_length: 50,
      time_taken_seconds: null,
      rank_in_level: null,
    },
    {
      competition_id: 2,
      registration_id: 7,
      student_id: 21,
      academy_id: 2,
      level: 2,
      slot: 9,
      student_name: 'Student 21',
      roll_no: 'R-21',
      attempt_id: 102,
      score: 49,
      paper_length: 50,
      time_taken_seconds: 300,
      rank_in_level: 1,
    },
  ];

  const res = await get(1, '/competitions/2/results');
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.competition.id, 2);
  assert.equal(res.body.competition.statusWords, 'Results out');
  assert.deepEqual(res.body.summary, {
    totalEntries: 2,
    satCount: 1,
    absentCount: 1,
    topRank: 1,
  });
  assert.deepEqual(
    res.body.results.map((r) => [
      r.studentName,
      r.rollNo,
      r.levelName,
      r.slotLabel,
      r.score,
      r.outOf,
      r.rankInLevel,
      r.absent,
    ]),
    [
      ['Student 11', 'R-11', 'Level 2', '09:00–10:00', 48, 50, 1, false],
      ['Student 13', 'R-13', 'Level 2', '10:00–11:00', null, 50, null, true],
    ],
  );
});

test('academy results before release returns empty results and zeroed summary', async () => {
  const res = await get(1, '/competitions/1/results');
  assert.equal(res.status, 200);
  assert.equal(res.body.competition.id, 1);
  assert.deepEqual(res.body.summary, {
    totalEntries: 0,
    satCount: 0,
    absentCount: 0,
    topRank: null,
  });
  assert.deepEqual(res.body.results, []);
});

test('academy results for draft or missing competition is 404', async () => {
  assert.equal((await get(1, '/competitions/3/results')).status, 404);
  assert.equal((await get(1, '/competitions/99/results')).status, 404);
});
