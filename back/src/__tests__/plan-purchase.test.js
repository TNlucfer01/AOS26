// AOS26: the Plan purchase (services/plan.purchase.js): whether a renewal, a
// Package change or an Add-on may be bought, the same for the owner website
// and the Academy app. Pure rules, so no database or HTTP is needed.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  addonPurchase,
  assertFitsAtRenewal,
  assertOtherPackage,
  changePurchase,
  renewPurchase,
} from '../services/plan.purchase.js';

const basic = {
  id: 1,
  name: 'Basic',
  price_per_month_paise: 100000,
  student_limit: 50,
  credits_per_month: 500,
};
const pro = {
  id: 3,
  name: 'Pro',
  price_per_month_paise: 300000,
  student_limit: 200,
  credits_per_month: 2000,
};
const topUp = { id: 7, name: '+500 credits', price_paise: 50000, is_offered: true, extra_credits: 500 };
const academy = (used) => ({ name: 'Bright Kids', students_used: used });

function refusal(fn) {
  try {
    fn();
  } catch (err) {
    return { code: err.code, message: err.message };
  }
  return null;
}

test('a renewal is refused when the price shown is not the price now', () => {
  const buy = (expectedAmountPaise) =>
    renewPurchase({
      academyId: 5,
      academy: { ...academy(10), package_id: 1 },
      pkg: basic,
      months: 3,
      expectedAmountPaise,
    });
  assert.equal(refusal(() => buy(1)).code, 'PRICE_CHANGED');
  assert.deepEqual(buy(354000), {
    academyId: 5,
    purpose: 'renew',
    packageId: 1,
    months: 3,
    baseAmountPaise: 300000,
    gstPaise: 54000,
    amountPaise: 354000,
    gives: { students: 50, credits: 1500 },
    mustFit: null,
  });
});

test('a renewal on another package needs the students to fit it; on the same one it does not', () => {
  const renew = (packageId, used, audience) =>
    renewPurchase({
      academyId: 5,
      academy: { ...academy(used), package_id: packageId },
      pkg: basic,
      months: 1,
      expectedAmountPaise: 118000,
      audience,
    });
  const limit = basic.student_limit;
  assert.equal(
    refusal(() => renew(2, limit)),
    null,
  );
  assert.equal(refusal(() => renew(2, limit + 1)).code, 'STUDENTS_DONT_FIT');
  assert.match(refusal(() => renew(2, limit + 1, 'academy')).message, /Contact Markitech/);
  assert.equal(renew(2, limit).mustFit.fail(99).code, 'STUDENTS_DONT_FIT');
  // Add-on places end with the plan, so an academy may stay on its own package over its limit.
  assert.equal(
    refusal(() => renew(1, limit + 1)),
    null,
  );
});

test('a bigger package waits for payment; a smaller one is paid at once', () => {
  const up = changePurchase({
    academyId: 5,
    academy: academy(10),
    from: basic,
    to: pro,
    days: 30,
    expectedAmountPaise: 236000,
  });
  assert.equal(up.purpose, 'upgrade');
  assert.equal(up.creditsDelta, 1500);
  assert.equal(up.paid, null);

  const down = changePurchase({
    academyId: 5,
    academy: academy(10),
    from: pro,
    to: basic,
    days: 30,
    expectedAmountPaise: 0,
  });
  assert.equal(down.purpose, 'downgrade');
  assert.equal(down.paid.note, 'Nothing to pay.');
});

test('students who do not fit are refused, now and again under the lock, in words for who asks', () => {
  const change = (used, audience) =>
    changePurchase({
      academyId: 5,
      academy: academy(used),
      from: pro,
      to: basic,
      days: 30,
      expectedAmountPaise: 0,
      audience,
    });
  assert.deepEqual(
    refusal(() => change(60, 'owner')),
    {
      code: 'STUDENTS_DONT_FIT',
      message:
        'Bright Kids has 60 students and Basic allows 50. Pick a bigger package, or make students inactive first.',
    },
  );
  assert.match(refusal(() => change(60, 'academy')).message, /^You have 60 students and Basic allows 50\./);
  // Exactly full fits; a student added before the lock is counted by mustFit.
  assert.match(change(50, 'owner').mustFit.fail(51).message, /^Bright Kids has 51 students/);
  assert.equal(
    refusal(() => assertFitsAtRenewal({ academy: academy(60), to: basic })).message,
    'Bright Kids has 60 students and Basic allows 50.',
  );
});

test('a change needs a plan and another package', () => {
  const check = (from, audience) =>
    refusal(() => assertOtherPackage({ academy: academy(1), from, to: basic, audience }));
  assert.deepEqual(check(undefined, 'owner'), {
    code: 'NOT_STARTED',
    message: 'This academy has no plan yet.',
  });
  assert.equal(check(basic, 'owner').message, 'Bright Kids is already on Basic.');
  assert.equal(check(basic, 'academy').message, 'You are already on Basic.');
  assert.equal(check(pro, 'owner'), null);
});

test('an add-on checks the shown price, unless the owner typed the total', () => {
  assert.equal(
    refusal(() => addonPurchase({ academyId: 5, addon: topUp, expectedAmountPaise: 1 })).code,
    'PRICE_CHANGED',
  );
  assert.equal(addonPurchase({ academyId: 5, addon: topUp, expectedAmountPaise: 59000 }).amountPaise, 59000);
  assert.equal(addonPurchase({ academyId: 5, addon: topUp, typedTotalPaise: 40000 }).amountPaise, 40000);
});
