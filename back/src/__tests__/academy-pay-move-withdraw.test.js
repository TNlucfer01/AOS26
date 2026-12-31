// AOS26: Academy app pay for entries, move slot, withdraw (app ticket #15).
// Pretend store rows stand in for Postgres; the pay route's Razorpay path is
// covered on a real database in db-payments.test.js.

import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../app.js';
import { config } from '../config/env.js';
import { signToken } from '../middlewares/auth.js';
import { academyStore } from '../models/academy.model.js';
import { competitionStore } from '../models/competition.model.js';
import { paymentStore } from '../models/payment.model.js';
import { clock } from '../routes/competitions.routes.js';
import { academyPaymentState } from '../services/academy.payment.js';
import { assertSlot } from '../services/competition.rules.js';
import { assertCompetitionCan } from '../services/competition.standing.js';
import { sessionLookups } from '../services/session.service.js';
import { AppError } from '../utils/httpError.js';

const comp = (id, status) => ({
  id,
  name: `Cup ${id}`,
  exam_opens_at: '2027-01-20T03:30:00.000Z', // 09:00 IST
  exam_closes_at: '2027-01-20T15:30:00.000Z', // 21:00 IST
  fee_per_student_paise: 15000,
  seats: 10,
  status,
});

let competitions;
let registrations;
let payments;

beforeEach(() => {
  competitions = [comp(1, 'registration_open'), comp(2, 'exam_live')];
  registrations = [
    { id: 1, competition_id: 1, academy_id: 1, slot: 9, paid: false },
    { id: 2, competition_id: 1, academy_id: 1, slot: 9, paid: true },
    { id: 3, competition_id: 1, academy_id: 2, slot: 9, paid: false },
    { id: 4, competition_id: 2, academy_id: 1, slot: 9, paid: false },
  ];
  payments = [
    {
      id: 50,
      academy_id: 1,
      purpose: 'competition_fee',
      amount_paise: 15000,
      status: 'pending',
      competition_id: 1,
    },
    {
      id: 51,
      academy_id: 2,
      purpose: 'competition_fee',
      amount_paise: 15000,
      status: 'paid',
      competition_id: 1,
    },
  ];
});

// The same rules as the SQL in models/competition.model.js and payment.model.js.
competitionStore.findById = async (id) => competitions.find((c) => c.id === id);
competitionStore.findForAcademy = competitionStore.findById;
competitionStore.moveSlots = async (competitionId, [regId], slot, academyId) => {
  const comp = competitions.find((c) => c.id === competitionId);
  assertCompetitionCan(comp, 'move');
  assertSlot(comp, slot);
  const r = registrations.find(
    (x) => x.id === regId && x.competition_id === competitionId && x.academy_id === academyId,
  );
  if (!r) throw new AppError(404, 'NOT_FOUND', 'No such registration.');
  r.slot = slot;
  return { moved: 1, tell: async () => {} };
};
competitionStore.withdrawRegistration = async (competitionId, regId, academyId) => {
  assertCompetitionCan(
    competitions.find((c) => c.id === competitionId),
    'withdraw',
  );
  const r = registrations.find(
    (x) => x.id === regId && x.competition_id === competitionId && x.academy_id === academyId,
  );
  if (!r) throw new AppError(404, 'NOT_FOUND', 'No such registration.');
  if (r.paid) throw new AppError(409, 'ALREADY_PAID', "A student you have paid for can't be removed.");
  registrations = registrations.filter((x) => x !== r);
  return [];
};
paymentStore.findForAcademy = async (id, academyId) =>
  payments.find((p) => p.id === id && p.academy_id === academyId);
academyStore.findById = async (id) => ({ id });
clock.tick = async () => {};
sessionLookups.academy = async () => new Date('2026-01-01T00:00:00Z');

const app = createApp();
const as = (req, academyId) =>
  req.set(
    'Authorization',
    `Bearer ${signToken({ sub: String(academyId), role: 'academy', academyId }, null)}`,
  );
const move = (academyId, c, reg, slot) =>
  as(request(app).put(`/api/academy/competitions/${c}/registrations/${reg}`), academyId).send({ slot });
const withdraw = (academyId, c, reg) =>
  as(request(app).delete(`/api/academy/competitions/${c}/registrations/${reg}`), academyId);

test('move slot changes the entry while registration is open', async () => {
  const res = await move(1, 1, 1, 14);
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(registrations[0].slot, 14);
});

test('move slot refuses a slot outside the competition', async () => {
  const res = await move(1, 1, 1, 22);
  assert.equal(res.status, 400);
  assert.equal(res.body.error.field, 'slot');
});

test('after registration closes, move and withdraw explain why not', async () => {
  const moved = await move(1, 2, 4, 10);
  assert.equal(moved.status, 409);
  assert.equal(moved.body.error.message, "Registration has closed, so the exam time can't be changed now.");
  const gone = await withdraw(1, 2, 4);
  assert.equal(gone.status, 409);
  assert.equal(gone.body.error.message, "Registration has closed, so students can't be removed now.");
});

test('withdraw removes an unpaid entry', async () => {
  assert.equal((await withdraw(1, 1, 1)).status, 204);
  assert.equal(
    registrations.some((r) => r.id === 1),
    false,
  );
});

test("paid entries can't be withdrawn", async () => {
  const res = await withdraw(1, 1, 2);
  assert.equal(res.status, 409);
  assert.equal(res.body.error.code, 'ALREADY_PAID');
});

test("tenant isolation: another academy can't move or withdraw this academy's entry", async () => {
  assert.equal((await move(2, 1, 1, 14)).status, 404);
  assert.equal((await withdraw(2, 1, 1)).status, 404);
  assert.equal(registrations[0].slot, 9);
});

test('pay is refused in words after registration closes', async () => {
  const res = await as(request(app).post('/api/academy/competitions/2/pay'), 1).send({
    registrationIds: [4],
  });
  assert.equal(res.status, 409);
  assert.equal(res.body.error.message, 'Registration has closed, so you can no longer pay for students.');
});

test('pay says so when online payment is not set up', async () => {
  const keys = { ...config.razorpay };
  config.razorpay.keyId = '';
  config.razorpay.keySecret = '';
  try {
    const res = await as(request(app).post('/api/academy/competitions/1/pay'), 1).send({
      registrationIds: [1],
    });
    assert.equal(res.status, 503);
    assert.equal(res.body.error.code, 'RAZORPAY_NOT_SET_UP');
  } finally {
    Object.assign(config.razorpay, keys);
  }
});

test('the app polls its own payment: Waiting for payment, then Paid', async () => {
  const get = () => as(request(app).get('/api/academy/payments/50'), 1);
  let res = await get();
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.deepEqual(
    [res.body.payment.state, res.body.payment.stateWords, res.body.payment.done],
    ['waiting', 'Waiting for payment', false],
  );
  payments[0].status = 'paid';
  res = await get();
  assert.deepEqual([res.body.payment.state, res.body.payment.done], ['paid', true]);
});

test("tenant isolation: another academy's payment is not found", async () => {
  const res = await as(request(app).get('/api/academy/payments/51'), 1);
  assert.equal(res.status, 404);
});

test('payment words: paid too late needs a look, and a cancelled one says nothing was taken', () => {
  assert.equal(
    academyPaymentState({ status: 'paid', note: 'Needs a look: Paid after registration closed.' }).state,
    'needs_look',
  );
  assert.equal(academyPaymentState({ status: 'failed' }).state, 'failed');
  assert.match(academyPaymentState({ status: 'failed' }).words, /Nothing was taken/);
});
