// AOS26: Academy app Plan and payments (app ticket #22), called the way the
// Flutter app does, with a pretend store (seam 1). Each academy reads only
// its own plan, credit history and payments.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../app.js';
import { signToken } from '../middlewares/auth.js';
import { academyHomeStore } from '../models/academyHome.model.js';
import { creditHistoryStore } from '../models/creditHistory.model.js';
import { planStore } from '../models/plan.model.js';
import { sessionLookups } from '../services/session.service.js';

const FUTURE = new Date(Date.now() + 40 * 24 * 60 * 60 * 1000);

const ROWS = {
  1: {
    id: 1,
    name: 'Academy 1',
    status: 'active',
    plan_ends_at: FUTURE,
    student_limit: 50,
    credits_total: 200,
    credits_used: 35,
    credits_held: 5,
    students_used: '12',
  },
  2: {
    id: 2,
    name: 'Academy 2',
    status: 'active',
    plan_ends_at: FUTURE,
    student_limit: 10,
    credits_total: 20,
    credits_used: 0,
    credits_held: 0,
    students_used: '1',
  },
};
const PACKAGES = { 1: { id: 3, name: 'Standard' }, 2: { id: 4, name: 'Starter' } };
const HISTORY = {
  1: [
    {
      id: 8,
      change: -1,
      reason: 'assessment',
      assessment_id: 4,
      assessment_name: 'Weekly 12',
      balance_after: 165,
      created_at: new Date('2026-12-10T05:00:00Z'),
    },
    {
      id: 7,
      change: 200,
      reason: 'plan_grant',
      balance_after: 200,
      created_at: new Date('2026-12-01T05:00:00Z'),
    },
  ],
  2: [
    {
      id: 9,
      change: 20,
      reason: 'plan_grant',
      balance_after: 20,
      created_at: new Date('2026-12-02T05:00:00Z'),
    },
  ],
};
const PAYMENTS = {
  1: [
    {
      id: 21,
      academy_id: 1,
      purpose: 'renew',
      package_name: 'Standard',
      amount_paise: 118000,
      status: 'paid',
      created_at: new Date('2026-12-01T05:00:00Z'),
      paid_at: new Date('2026-12-01T05:10:00Z'),
    },
    {
      id: 22,
      academy_id: 1,
      purpose: 'addon',
      addon_name: '+500 credits',
      amount_paise: 59000,
      status: 'pending',
      created_at: new Date('2026-12-12T05:00:00Z'),
      paid_at: null,
    },
  ],
  2: [],
};

academyHomeStore.summaryRow = async (id) => ROWS[id];
planStore.currentPackage = async (id) => PACKAGES[id];
creditHistoryStore.listForAcademy = async (id) => HISTORY[id];
planStore.listPayments = async ({ academyId }) => ({ rows: PAYMENTS[academyId] });
sessionLookups.academy = async () => new Date('2026-01-01T00:00:00Z');

const app = createApp();
const get = (academyId) =>
  request(app)
    .get('/api/academy/plan')
    .set(
      'Authorization',
      `Bearer ${signToken({ sub: String(academyId), role: 'academy', academyId }, null)}`,
    );

test('the plan: package, end date, students used and limit, and credits', async () => {
  const res = await get(1);
  assert.equal(res.status, 200);
  const { plan } = res.body;
  assert.equal(plan.packageId, 3);
  assert.equal(plan.packageName, 'Standard');
  assert.equal(plan.standing, 'active');
  assert.equal(plan.planEndsAt, FUTURE.toISOString());
  assert.equal(plan.studentsUsed, 12);
  assert.equal(plan.studentLimit, 50);
  assert.equal(plan.creditsTotal, 200);
  assert.equal(plan.creditsUsed, 35);
  assert.equal(plan.creditsHeld, 5);
  assert.equal(plan.creditsLeft, 160, 'held credits are not left to spend');
});

test('the credit history, newest first, with its words', async () => {
  const { creditHistory } = (await get(1)).body;
  assert.deepEqual(creditHistory, [
    {
      id: 8,
      change: -1,
      reasonText: 'Assessment: Weekly 12',
      balanceAfter: 165,
      createdAt: '2026-12-10T05:00:00.000Z',
      assessmentId: 4,
    },
    {
      id: 7,
      change: 200,
      reasonText: 'Plan started',
      balanceAfter: 200,
      createdAt: '2026-12-01T05:00:00.000Z',
      assessmentId: null,
    },
  ]);
});

test("each payment's purpose, amount and status", async () => {
  const { payments } = (await get(1)).body;
  assert.deepEqual(payments, [
    {
      id: 21,
      purpose: 'renew',
      description: 'Renew · Standard',
      amountPaise: 118000,
      status: 'paid',
      statusWords: 'Paid',
      createdAt: '2026-12-01T05:00:00.000Z',
      paidAt: '2026-12-01T05:10:00.000Z',
    },
    {
      id: 22,
      purpose: 'addon',
      description: 'Add-on · +500 credits',
      amountPaise: 59000,
      status: 'pending',
      statusWords: 'Waiting for payment',
      createdAt: '2026-12-12T05:00:00.000Z',
      paidAt: null,
    },
  ]);
});

test("another academy's token reads only its own plan", async () => {
  const res = await get(2);
  assert.equal(res.body.plan.packageName, 'Starter');
  assert.equal(res.body.plan.studentLimit, 10);
  assert.deepEqual(res.body.payments, []);
  assert.deepEqual(
    res.body.creditHistory.map((h) => h.id),
    [9],
  );
});

test('the plan needs an academy login', async () => {
  assert.equal((await request(app).get('/api/academy/plan')).status, 401);
});
