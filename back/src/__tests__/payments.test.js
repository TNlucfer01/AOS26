// AOS26: M06 owner payments API tests (purpose filter and revenue breakdown).
// Stubs planStore so these run anywhere with `npm test --prefix back`.

import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../app.js';
import { signToken } from '../middlewares/auth.js';
import { sessionLookups } from '../services/session.service.js';
import { planStore } from '../models/plan.model.js';

const OWNER = '55555555-5555-4555-8555-555555555555';
sessionLookups.owner = async (id) => (id === OWNER ? new Date('2026-01-01T00:00:00Z') : undefined);
const ownerToken = signToken({ sub: OWNER, role: 'owner' });
const app = createApp();
const get = (path) => request(app).get(`/api/owner${path}`).set('Authorization', `Bearer ${ownerToken}`);

let lastListFilter;
let lastRevenueFilter;

beforeEach(() => {
  lastListFilter = null;
  lastRevenueFilter = null;
  planStore.listPayments = async (f) => {
    lastListFilter = f;
    return { rows: [], total: 0, paidPaise: 0 };
  };
  planStore.moneyReceived = async () => 0;
  planStore.revenue = async (r) => {
    lastRevenueFilter = r;
    return {
      points: [{ start: r.from, paise: 150000, count: 2 }],
      packagesPaise: 100000,
      addonsPaise: 50000,
    };
  };
});

test('GET /api/owner/payments forwards purpose filter (packages, addons, competition_fee) and ignores all/unknown', async () => {
  let res = await get('/payments?purpose=packages');
  assert.equal(res.status, 200);
  assert.equal(lastListFilter.purpose, 'packages');

  res = await get('/payments?purpose=addons');
  assert.equal(res.status, 200);
  assert.equal(lastListFilter.purpose, 'addons');

  res = await get('/payments?purpose=competition_fee');
  assert.equal(res.status, 200);
  assert.equal(lastListFilter.purpose, 'competition_fee');

  res = await get('/payments?purpose=all');
  assert.equal(res.status, 200);
  assert.equal(lastListFilter.purpose, undefined);

  res = await get('/payments/export.csv?purpose=addons');
  assert.equal(res.status, 200);
  assert.equal(lastListFilter.purpose, 'addons');
});

test("the payments CSV dates a payment by India's day, not UTC's", async () => {
  planStore.listPayments = async () => ({
    // "Paid on 1 December" is saved as midnight in India: still 30 November in UTC.
    rows: [
      {
        academy_name: 'Bright',
        purpose: 'renew',
        amount_paise: 118000,
        method: 'manual',
        status: 'paid',
        paid_at: new Date('2026-11-30T18:30:00Z'),
      },
    ],
  });
  const res = await get('/payments/export.csv');
  assert.match(res.text.split('\n')[1], /^2026-12-01,Bright,/);
});

test('GET /api/owner/payments/revenue returns packagesPaise and addonsPaise scoped to range and academyId', async () => {
  const res = await get('/payments/revenue?range=7d&academyId=42');
  assert.equal(res.status, 200);
  assert.equal(lastRevenueFilter.range, '7d');
  assert.equal(lastRevenueFilter.academyId, 42);
  assert.equal(res.body.totalPaise, 150000);
  assert.equal(res.body.count, 2);
  assert.equal(res.body.packagesPaise, 100000);
  assert.equal(res.body.addonsPaise, 50000);
});

test('POST /api/owner/payments/:id/mark-paid clears a demo Razorpay link without Razorpay, but not a real one', async () => {
  const { paymentStore } = await import('../models/payment.model.js');
  const { config } = await import('../config/env.js');
  const { razorpay } = await import('../services/razorpay.service.js');
  const keys = { ...config.razorpay };
  const fetchBefore = razorpay.fetch;
  config.razorpay.keyId = '';
  config.razorpay.keySecret = '';
  let calledRazorpay = false;
  razorpay.fetch = async () => {
    calledRazorpay = true;
    return { ok: true, json: async () => ({}) };
  };
  const row = {
    id: '7',
    academy_id: '3',
    academy_name: 'Bright Beads Centre',
    purpose: 'renew',
    amount_paise: 295000,
    status: 'pending',
    method: 'razorpay',
  };
  let found;
  const cleared = [];
  const marked = [];
  planStore.findPayment = async () => found;
  paymentStore.clearRazorpayLink = async (id) => cleared.push(id);
  paymentStore.markPaid = async (id) => {
    marked.push(id);
    found = { ...found, status: 'paid', method: 'manual', razorpay_link_id: null };
  };
  const post = () =>
    request(app)
      .post('/api/owner/payments/7/mark-paid')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ paidOn: '2026-12-01', paidBy: 'upi', reference: 'UPI-1' });
  try {
    found = { ...row, razorpay_link_id: 'plink_DEMOBRIGHT11' };
    let res = await post();
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.body.payment.status, 'paid');
    assert.deepEqual(cleared, ['7']);
    assert.deepEqual(marked, [7]);
    assert.equal(calledRazorpay, false);

    // A real link might have been paid online, so it still has to be cancelled on Razorpay first.
    found = { ...row, razorpay_link_id: 'plink_Q2abcXYZ123456' };
    res = await post();
    assert.equal(res.status, 409);
    assert.equal(res.body.error.code, 'LINK_NOT_CANCELLED');
    assert.deepEqual(marked, [7]);
  } finally {
    Object.assign(config.razorpay, keys);
    razorpay.fetch = fetchBefore;
  }
});

test('GET /api/public/razorpay/callback settles a paid link via Razorpay and returns confirmation HTML', async () => {
  const { config } = await import('../config/env.js');
  const { paymentStore } = await import('../models/payment.model.js');
  const { razorpay } = await import('../services/razorpay.service.js');
  const keys = { ...config.razorpay };
  const fetchBefore = razorpay.fetch;
  const findBefore = paymentStore.findByRazorpayLinkId;
  const recordBefore = paymentStore.recordRazorpayPaid;
  config.razorpay.keyId = 'rzp_test_x';
  config.razorpay.keySecret = 'secret';

  let row = {
    id: 37,
    status: 'pending',
    amount_paise: 10000,
    razorpay_link_id: 'plink_TESTCB123',
  };
  let recorded = null;

  paymentStore.findByRazorpayLinkId = async (linkId) => (linkId === row.razorpay_link_id ? row : null);
  paymentStore.recordRazorpayPaid = async (r) => {
    recorded = r;
    row = { ...row, status: 'paid' };
    return 'paid';
  };
  razorpay.fetch = async (url, opts = {}) => {
    if (url.endsWith('/payment_links/plink_TESTCB123') && opts.method === 'GET') {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          id: 'plink_TESTCB123',
          status: 'paid',
          amount_paid: 10000,
          order_id: 'order_TEST1',
          payments: [{ payment_id: 'pay_TEST1', status: 'captured' }],
        }),
      };
    }
    throw new Error(`Unexpected Razorpay call: ${opts.method} ${url}`);
  };

  try {
    const res = await request(app).get(
      '/api/public/razorpay/callback?razorpay_payment_link_id=plink_TESTCB123',
    );
    assert.equal(res.status, 200);
    assert.match(res.text, /Payment completed/i);
    assert.doesNotMatch(res.text, /aosacademy:/); // a website link never opens the app
    assert.deepEqual(recorded, {
      linkId: 'plink_TESTCB123',
      razorpayPaymentId: 'pay_TEST1',
      razorpayOrderId: 'order_TEST1',
      amountPaise: 10000,
    });

    // Paid in the Academy app: an Android phone goes back to it, a computer has no app.
    const appPage = (agent) =>
      request(app)
        .get('/api/public/razorpay/callback/app?razorpay_payment_link_id=plink_TESTCB123')
        .set('User-Agent', agent);
    const phone = await appPage('Mozilla/5.0 (Linux; Android 14) Chrome/130');
    assert.match(phone.text, /Payment completed/i);
    assert.match(phone.text, /http-equiv="refresh" content="0;url=aosacademy:\/\/payment"/);
    assert.match(phone.text, /<a href="aosacademy:\/\/payment">/);
    assert.doesNotMatch((await appPage('Mozilla/5.0 (Windows NT 10.0)')).text, /aosacademy:/);
  } finally {
    Object.assign(config.razorpay, keys);
    razorpay.fetch = fetchBefore;
    paymentStore.findByRazorpayLinkId = findBefore;
    paymentStore.recordRazorpayPaid = recordBefore;
  }
});
