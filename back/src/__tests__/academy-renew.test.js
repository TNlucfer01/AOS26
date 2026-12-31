// AOS26: Academy app Renew the plan (app ticket #23), called the way the
// Flutter app does, with pretend stores and a pretend Razorpay (seam 1).
// The Quote is the real one: price x months + 18% GST (D-76).

import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../app.js';
import { config } from '../config/env.js';
import { signToken } from '../middlewares/auth.js';
import { academyHomeStore } from '../models/academyHome.model.js';
import { academyStore } from '../models/academy.model.js';
import { packageStore } from '../models/package.model.js';
import { planStore } from '../models/plan.model.js';
import { paymentStore } from '../models/payment.model.js';
import { razorpay } from '../services/razorpay.service.js';
import { sessionLookups } from '../services/session.service.js';
import { AppError } from '../utils/httpError.js';

const FUTURE = new Date(Date.now() + 20 * 24 * 60 * 60 * 1000);
const PAST = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000);

const STANDARD = {
  id: 3,
  name: 'Standard',
  price_per_month_paise: 100000,
  student_limit: 50,
  credits_per_month: 200,
};
const STARTER = {
  id: 4,
  name: 'Starter',
  price_per_month_paise: 50000,
  student_limit: 10,
  credits_per_month: 50,
};
const PACKAGES = { 3: STANDARD, 4: STARTER };

let academies;
let payments;
let links;

beforeEach(() => {
  academies = {
    1: {
      id: 1,
      name: 'Academy 1',
      email: 'a1@test.local',
      phone: '9876500001',
      status: 'active',
      plan_ends_at: FUTURE,
      package_id: 3,
      next_package_id: null,
      student_limit: 50,
      credits_total: 200,
      credits_used: 50,
      credits_held: 10,
      students_used: '12',
    },
    2: {
      id: 2,
      name: 'Academy 2',
      email: 'a2@test.local',
      phone: '9876500002',
      status: 'expired',
      plan_ends_at: PAST,
      package_id: 4,
      next_package_id: null,
      student_limit: 10,
      credits_total: 50,
      credits_used: 20,
      credits_held: 0,
      students_used: '3',
    },
  };
  payments = [];
  links = [];
  config.razorpay.keyId = 'rzp_test_key';
  config.razorpay.keySecret = 'secret';
});

academyStore.findById = async (id) => academies[id];
academyHomeStore.summaryRow = async (id) => academies[id];
packageStore.findPackage = async (id) => PACKAGES[id];
planStore.createPayment = async (p) => {
  const pending = payments.find(
    (x) =>
      x.academy_id === p.academyId &&
      x.status === 'pending' &&
      ['renew', 'upgrade', 'downgrade'].includes(x.purpose),
  );
  if (pending) throw new AppError(409, 'PENDING_EXISTS', 'owner words');
  const id = 70 + payments.length;
  payments.push({
    id,
    academy_id: p.academyId,
    purpose: p.purpose,
    package_id: p.packageId,
    package_name: PACKAGES[p.packageId].name,
    months: p.months,
    amount_paise: p.amountPaise,
    sold_students: p.gives.students,
    sold_credits: p.gives.credits,
    base_amount_paise: p.baseAmountPaise,
    gst_paise: p.gstPaise,
    status: 'pending',
    razorpay_link_url: null,
  });
  return id;
};
planStore.findPayment = async (id) => payments.find((p) => p.id === id);
planStore.daysLeft = async (id) => {
  const left = (new Date(academies[id].plan_ends_at) - Date.now()) / 864e5;
  return Math.max(0, Math.ceil(left));
};
paymentStore.linkNotMade = async (id) => {
  payments.find((p) => p.id === id).status = 'failed';
};
paymentStore.waitingPlan = async (academyId) =>
  payments.find((p) => p.academy_id === academyId && p.status === 'pending');
razorpay.createLink = async (p) => {
  links.push(p);
  return { id: `plink_${p.paymentId}`, url: `https://rzp.io/i/${p.paymentId}` };
};
paymentStore.saveRazorpayLink = async (paymentId, link) => {
  payments.find((p) => p.id === paymentId).razorpay_link_url = link.url;
  return true;
};
sessionLookups.academy = async () => new Date('2026-01-01T00:00:00Z');

const app = createApp();
const token = (academyId) =>
  `Bearer ${signToken({ sub: String(academyId), role: 'academy', academyId }, null)}`;
const quote = (academyId) =>
  request(app).get('/api/academy/plan/renew').set('Authorization', token(academyId));
const renew = (academyId, body) =>
  request(app).post('/api/academy/plan/renew').set('Authorization', token(academyId)).send(body);

test('the Quote for 1, 3, 6 and 12 months: price x months + 18% GST', async () => {
  const res = await quote(1);
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.packageName, 'Standard');
  assert.deepEqual(
    res.body.options.map((o) => [o.months, o.baseAmountPaise, o.gstPaise, o.amountPaise, o.credits]),
    [
      [1, 100000, 18000, 118000, 200],
      [3, 300000, 54000, 354000, 600],
      [6, 600000, 108000, 708000, 1200],
      [12, 1200000, 216000, 1416000, 2400],
    ],
  );
});

test('an early renewal warns that the credits left will end, and days carry over', async () => {
  const res = await quote(1);
  assert.equal(res.body.creditsLeft, 140, '200 - 50 used - 10 held');
  assert.equal(res.body.creditsWarning, 'Your 140 credits left will end when the new plan starts.');
  assert.ok(res.body.daysLeft >= 19 && res.body.daysLeft <= 20);
});

test('each choice says when the new plan would run: from today, with the days left added', async () => {
  const before = Date.now();
  const res = await quote(1);
  const days = res.body.daysLeft;
  for (const o of res.body.options) {
    const starts = new Date(o.startsAt);
    assert.ok(starts.getTime() >= before - 1000 && starts.getTime() <= Date.now() + 1000, 'starts now');
    const ends = new Date(o.endsAt);
    const months =
      (ends.getUTCFullYear() - starts.getUTCFullYear()) * 12 + ends.getUTCMonth() - starts.getUTCMonth();
    assert.ok(months >= o.months && months <= o.months + 1, `${o.months} months and ${days} days`);
    assert.ok(ends.getTime() - starts.getTime() >= (o.months * 28 + days) * 864e5);
  }
  const ended = await quote(2);
  const one = ended.body.options[0];
  const span = new Date(one.endsAt).getTime() - new Date(one.startsAt).getTime();
  assert.ok(span <= 31 * 864e5, 'no days carry over');
});

test('with an ended plan there is no credits warning and renew still works', async () => {
  const q = await quote(2);
  assert.equal(q.body.creditsWarning, null);
  assert.equal(q.body.daysLeft, 0);
  const res = await renew(2, { months: 1, expectedAmountPaise: 59000 });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  assert.deepEqual(res.body, { paymentId: 70, url: 'https://rzp.io/i/70', amountPaise: 59000 });
});

test('renew opens a waiting renewal and returns its payment link', async () => {
  const res = await renew(1, { months: 3, expectedAmountPaise: 354000 });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  assert.deepEqual(res.body, { paymentId: 70, url: 'https://rzp.io/i/70', amountPaise: 354000 });
  assert.deepEqual(
    [payments[0].purpose, payments[0].package_id, payments[0].months, payments[0].amount_paise],
    ['renew', 3, 3, 354000],
  );
  assert.equal(links[0].description, 'Academy 1: Renew · Standard');
});

test('a changed price is refused with PRICE_CHANGED and nothing is opened', async () => {
  const res = await renew(1, { months: 3, expectedAmountPaise: 300000 });
  assert.equal(res.status, 409);
  assert.equal(res.body.error.code, 'PRICE_CHANGED');
  assert.equal(payments.length, 0);
});

test('only 1, 3, 6 or 12 months', async () => {
  const res = await renew(1, { months: 2, expectedAmountPaise: 236000 });
  assert.equal(res.status, 400);
  assert.equal(res.body.error.field, 'months');
});

test('pressing Pay twice gets the same link; a different renewal is refused in words', async () => {
  await renew(1, { months: 1, expectedAmountPaise: 118000 });
  const again = await renew(1, { months: 1, expectedAmountPaise: 118000 });
  assert.equal(again.status, 201);
  assert.equal(again.body.paymentId, 70);
  assert.equal(payments.length, 1);
  const other = await renew(1, { months: 6, expectedAmountPaise: 708000 });
  assert.equal(other.status, 409);
  assert.equal(other.body.error.code, 'PENDING_EXISTS');
  assert.match(other.body.error.message, /already have a renewal/);
});

test('the renewal is on the package Markitech set for the next renewal', async () => {
  academies[1].next_package_id = 4;
  academies[1].students_used = '10'; // all of them fit it
  const q = await quote(1);
  assert.equal(q.body.packageName, 'Starter');
  assert.equal(q.body.options[0].amountPaise, 59000);
});

test('online payment not set up is said in words', async () => {
  config.razorpay.keyId = '';
  const res = await renew(1, { months: 1, expectedAmountPaise: 118000 });
  assert.equal(res.status, 503);
  assert.equal(res.body.error.code, 'RAZORPAY_NOT_SET_UP');
});

test('a link that could not be made leaves no payment waiting', async () => {
  const real = razorpay.createLink;
  razorpay.createLink = async () => {
    throw new AppError(502, 'RAZORPAY_ERROR', 'Razorpay is down.');
  };
  try {
    const res = await renew(1, { months: 1, expectedAmountPaise: 118000 });
    assert.equal(res.status, 502);
    assert.equal(payments[0].status, 'failed');
  } finally {
    razorpay.createLink = real;
  }
});

test("each academy renews its own plan: another academy's token gets its own package", async () => {
  const res = await renew(2, { months: 1, expectedAmountPaise: 59000 });
  assert.equal(payments[0].academy_id, 2);
  assert.equal(res.body.amountPaise, 59000);
  assert.equal((await quote(2)).body.packageName, 'Starter');
});
