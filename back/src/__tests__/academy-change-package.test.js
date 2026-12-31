// AOS26: Academy app Change package and buy add-ons (app ticket #24),
// called the way the Flutter app does, with pretend stores and a pretend
// Razorpay (seam 1). The Quote is the real one.

import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../app.js';
import { config } from '../config/env.js';
import { signToken } from '../middlewares/auth.js';
import { academyStore } from '../models/academy.model.js';
import { packageStore } from '../models/package.model.js';
import { planStore } from '../models/plan.model.js';
import { paymentStore } from '../models/payment.model.js';
import { razorpay } from '../services/razorpay.service.js';
import { sessionLookups } from '../services/session.service.js';

const FUTURE = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
const PAST = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000);

const STARTER = {
  id: 4,
  name: 'Starter',
  price_per_month_paise: 50000,
  student_limit: 10,
  credits_per_month: 50,
};
const STANDARD = {
  id: 3,
  name: 'Standard',
  price_per_month_paise: 100000,
  student_limit: 50,
  credits_per_month: 200,
};
const PRO = { id: 5, name: 'Pro', price_per_month_paise: 200000, student_limit: 200, credits_per_month: 500 };
const OLD = {
  id: 6,
  name: 'Old',
  price_per_month_paise: 1000,
  student_limit: 5,
  credits_per_month: 5,
  retired_at: PAST,
};
const PACKAGES = [STARTER, STANDARD, PRO, OLD];
const ADDONS = [
  {
    id: 1,
    name: '+500 credits',
    price_paise: 50000,
    extra_students: 0,
    extra_credits: 500,
    is_offered: true,
  },
  { id: 2, name: '+20 students', price_paise: 40000, extra_students: 20, extra_credits: 0, is_offered: true },
  { id: 3, name: 'Hidden', price_paise: 1000, extra_students: 1, extra_credits: 0, is_offered: false },
];

let academies;
let payments;

beforeEach(() => {
  academies = {
    1: {
      id: 1,
      name: 'Academy 1',
      email: 'a1@x',
      phone: '9',
      status: 'active',
      plan_ends_at: FUTURE,
      package_id: 3,
      students_used: '12',
    },
    2: {
      id: 2,
      name: 'Academy 2',
      email: 'a2@x',
      phone: '8',
      status: 'active',
      plan_ends_at: PAST,
      package_id: 4,
      students_used: '3',
    },
  };
  payments = [];
  config.razorpay.keyId = 'rzp_test_key';
  config.razorpay.keySecret = 'secret';
});

academyStore.findById = async (id) => academies[id];
planStore.currentPackage = async (id) => PACKAGES.find((p) => p.id === academies[id].package_id);
planStore.daysLeft = async () => 30;
packageStore.listPackages = async () => PACKAGES;
packageStore.findPackage = async (id) => PACKAGES.find((p) => p.id === id);
packageStore.listAddons = async () => ADDONS;
packageStore.findAddon = async (id) => ADDONS.find((a) => a.id === id);
planStore.createPayment = async (p) => {
  if (p.mustFit && Number(academies[p.academyId].students_used) > p.mustFit.pkg.student_limit) {
    throw p.mustFit.fail(Number(academies[p.academyId].students_used));
  }
  const id = 80 + payments.length;
  payments.push({
    id,
    academy_id: p.academyId,
    purpose: p.purpose,
    package_id: p.packageId ?? null,
    package_name: PACKAGES.find((x) => x.id === p.packageId)?.name,
    addon_id: p.addonId ?? null,
    addon_name: ADDONS.find((x) => x.id === p.addonId)?.name,
    amount_paise: p.amountPaise,
    sold_students: p.gives.students,
    sold_credits: p.gives.credits,
    credits_delta: p.creditsDelta ?? null,
    status: p.paid ? 'paid' : 'pending',
    razorpay_link_url: null,
  });
  return id;
};
planStore.findPayment = async (id) => payments.find((p) => p.id === id);
paymentStore.waitingPlan = async (academyId) =>
  payments.find((p) => p.academy_id === academyId && p.status === 'pending' && p.purpose !== 'addon');
paymentStore.waitingAddon = async (academyId, addonId) =>
  payments.find((p) => p.academy_id === academyId && p.addon_id === addonId && p.status === 'pending');
razorpay.createLink = async (p) => ({ id: `plink_${p.paymentId}`, url: `https://rzp.io/i/${p.paymentId}` });
paymentStore.saveRazorpayLink = async (paymentId, link) => {
  payments.find((p) => p.id === paymentId).razorpay_link_url = link.url;
  return true;
};
sessionLookups.academy = async () => new Date('2026-01-01T00:00:00Z');

const app = createApp();
const token = (academyId) =>
  `Bearer ${signToken({ sub: String(academyId), role: 'academy', academyId }, null)}`;
const get = (academyId, path) => request(app).get(path).set('Authorization', token(academyId));
const post = (academyId, path, body) =>
  request(app).post(path).set('Authorization', token(academyId)).send(body);

test('packages on offer with the Quote to change now; retired ones are left out', async () => {
  const res = await get(1, '/api/academy/plan/packages');
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.deepEqual(
    res.body.packages.map((p) => [p.name, p.current, p.quote.amountPaise, p.quote.creditsChange]),
    [
      ['Starter', false, 0, -150],
      ['Standard', true, 0, 0],
      ['Pro', false, 118000, 300],
    ],
  );
  assert.equal(res.body.planEndsAt, FUTURE.toISOString(), 'the end date stays');
});

test('a package whose limit is below the students now warns', async () => {
  const res = await get(1, '/api/academy/plan/packages');
  const starter = res.body.packages.find((p) => p.name === 'Starter');
  assert.equal(starter.quote.studentsFit, false);
  assert.match(starter.overLimitWarning, /^You have 12 students and Starter allows 10\./);
  assert.equal(res.body.packages.find((p) => p.name === 'Pro').overLimitWarning, null);
});

test('changing up opens the payment link; the server checks the total shown', async () => {
  const refused = await post(1, '/api/academy/plan/change-package', {
    packageId: 5,
    expectedAmountPaise: 100,
  });
  assert.equal(refused.body.error.code, 'PRICE_CHANGED');
  const res = await post(1, '/api/academy/plan/change-package', {
    packageId: 5,
    expectedAmountPaise: 118000,
  });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  assert.deepEqual(res.body, {
    paymentId: 80,
    url: 'https://rzp.io/i/80',
    amountPaise: 118000,
    applied: false,
  });
  assert.deepEqual(
    [payments[0].purpose, payments[0].package_id, payments[0].credits_delta],
    ['upgrade', 5, 300],
  );
});

test('changing down with nothing to pay happens at once', async () => {
  academies[1].students_used = '8';
  const res = await post(1, '/api/academy/plan/change-package', { packageId: 4, expectedAmountPaise: 0 });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  assert.deepEqual(res.body, { paymentId: 80, url: null, amountPaise: 0, applied: true });
  assert.equal(payments[0].status, 'paid');
  assert.equal(payments[0].purpose, 'downgrade');
});

test('a package the students do not fit is refused with the warning words', async () => {
  const res = await post(1, '/api/academy/plan/change-package', { packageId: 4, expectedAmountPaise: 0 });
  assert.equal(res.status, 409);
  assert.equal(res.body.error.code, 'STUDENTS_DONT_FIT');
  assert.match(res.body.error.message, /You have 12 students and Starter allows 10/);
  assert.equal(payments.length, 0);
});

test('the same package, a retired one, or none is refused', async () => {
  assert.equal(
    (await post(1, '/api/academy/plan/change-package', { packageId: 3, expectedAmountPaise: 0 })).body.error
      .code,
    'SAME',
  );
  assert.equal(
    (await post(1, '/api/academy/plan/change-package', { packageId: 6, expectedAmountPaise: 0 })).status,
    400,
  );
  assert.equal((await post(1, '/api/academy/plan/change-package', {})).body.error.field, 'packageId');
});

test('with an ended plan, change package and add-ons are refused with Renew', async () => {
  const change = await post(2, '/api/academy/plan/change-package', { packageId: 3, expectedAmountPaise: 0 });
  assert.equal(change.status, 409);
  assert.equal(change.body.error.code, 'NOT_ACTIVE');
  assert.deepEqual(change.body.error.offers, ['renew']);
  const addon = await post(2, '/api/academy/plan/addons', { addonId: 1, expectedAmountPaise: 59000 });
  assert.equal(addon.body.error.code, 'NOT_ACTIVE');
});

test('add-ons on offer with their price + 18% GST', async () => {
  const res = await get(1, '/api/academy/plan/addons');
  assert.deepEqual(res.body.addons, [
    {
      id: 1,
      name: '+500 credits',
      extraStudents: 0,
      extraCredits: 500,
      baseAmountPaise: 50000,
      gstPaise: 9000,
      amountPaise: 59000,
    },
    {
      id: 2,
      name: '+20 students',
      extraStudents: 20,
      extraCredits: 0,
      baseAmountPaise: 40000,
      gstPaise: 7200,
      amountPaise: 47200,
    },
  ]);
});

test('buying an add-on opens its payment link; pressing twice gets the same link', async () => {
  const res = await post(1, '/api/academy/plan/addons', { addonId: 2, expectedAmountPaise: 47200 });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  assert.deepEqual(res.body, { paymentId: 80, url: 'https://rzp.io/i/80', amountPaise: 47200 });
  assert.deepEqual([payments[0].purpose, payments[0].addon_id], ['addon', 2]);
  const again = await post(1, '/api/academy/plan/addons', { addonId: 2, expectedAmountPaise: 47200 });
  assert.equal(again.body.paymentId, 80);
  assert.equal(payments.length, 1);
});

test('a hidden add-on or a changed price is refused', async () => {
  assert.equal(
    (await post(1, '/api/academy/plan/addons', { addonId: 3, expectedAmountPaise: 1180 })).status,
    400,
  );
  const changed = await post(1, '/api/academy/plan/addons', { addonId: 1, expectedAmountPaise: 50000 });
  assert.equal(changed.body.error.code, 'PRICE_CHANGED');
});

test("each academy changes only its own plan: payments go to the token's academy", async () => {
  academies[2].plan_ends_at = FUTURE;
  const res = await post(2, '/api/academy/plan/change-package', { packageId: 3, expectedAmountPaise: 59000 });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  assert.equal(payments[0].academy_id, 2);
  const list = await get(2, '/api/academy/plan/packages');
  assert.equal(list.body.packages.find((p) => p.current).name, 'Starter');
});
