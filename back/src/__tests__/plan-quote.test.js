// AOS26: the Quote (services/plan.quote.js): what each plan purchase costs
// and gives. Pure rules, so no database or HTTP is needed.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  assertUsablePackage,
  isUsablePackage,
  planEndsAfter,
  quoteAddon,
  quoteChange,
  quoteFirstPlan,
  quoteRenew,
} from '../services/plan.quote.js';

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
const topUp = {
  id: 7,
  name: '+500 credits',
  price_paise: 49900,
  is_offered: true,
  extra_credits: 500,
  extra_students: 0,
};

function codeOf(fn) {
  try {
    fn();
  } catch (err) {
    return err.code;
  }
  return null;
}

test('a renewal is price x months + 18% GST, with the package limits and credits', () => {
  const q = quoteRenew({ pkg: basic, months: 3 });
  assert.equal(q.baseAmountPaise, 300000);
  assert.equal(q.gstPaise, 54000);
  assert.equal(q.amountPaise, 354000);
  assert.equal(q.credits, 1500);
  assert.equal(q.studentLimit, 50);
});

test('a renewal needs a usable package and 1, 3, 6 or 12 months', () => {
  assert.equal(
    codeOf(() => quoteRenew({ pkg: undefined, months: 3 })),
    'REQUIRED',
  );
  assert.equal(
    codeOf(() => quoteRenew({ pkg: { ...basic, retired_at: new Date() }, months: 3 })),
    'RETIRED',
  );
  assert.equal(
    codeOf(() => quoteRenew({ pkg: { ...basic, price_per_month_paise: null }, months: 3 })),
    'PACKAGE_NOT_SET',
  );
  assert.equal(
    codeOf(() => quoteRenew({ pkg: basic, months: 2 })),
    'INVALID',
  );
});

test('the usable-package rule says the same thing with and without throwing', () => {
  for (const pkg of [
    basic,
    { ...basic, retired_at: new Date() },
    { ...basic, student_limit: 0 },
    undefined,
  ]) {
    assert.equal(isUsablePackage(pkg), codeOf(() => assertUsablePackage(pkg)) === null);
  }
});

test('a first plan quotes the list price, or splits GST out of a typed total', () => {
  const list = quoteFirstPlan({ pkg: basic, months: 1 });
  assert.equal(list.amountPaise, 118000);
  assert.equal(list.listAmountPaise, 118000);
  const typed = quoteFirstPlan({ pkg: basic, months: 1, typedTotalPaise: 100000 });
  assert.equal(typed.amountPaise, 100000);
  assert.equal(typed.baseAmountPaise + typed.gstPaise, 100000);
  assert.equal(typed.listAmountPaise, 118000);
});

test('changing package: pay the difference + 18% GST for the days left, never below zero', () => {
  const up = quoteChange({ fromPackage: basic, toPackage: pro, days: 15 });
  assert.equal(up.baseAmountPaise, 100000);
  assert.equal(up.gstPaise, 18000);
  assert.equal(up.amountPaise, 118000);
  assert.equal(up.credits, 750);
  assert.equal(up.isUpgrade, true);
  const down = quoteChange({ fromPackage: pro, toPackage: basic, days: 15 });
  assert.equal(down.amountPaise, 0);
  assert.equal(down.credits, -750);
  assert.equal(down.isUpgrade, false);
});

test('a package change base is rounded to whole rupees', () => {
  const odd = { ...pro, price_per_month_paise: 100100 };
  // 100 paise x 7 / 30 = 23.3 paise: rounds to 0 rupees
  assert.equal(quoteChange({ fromPackage: basic, toPackage: odd, days: 7 }).baseAmountPaise, 0);
  assert.equal(quoteChange({ fromPackage: basic, toPackage: pro, days: 1 }).baseAmountPaise % 100, 0);
});

test('a package change says whether the students fit', () => {
  assert.equal(
    quoteChange({ fromPackage: pro, toPackage: basic, days: 10, studentsUsed: 50 }).studentsFit,
    true,
  );
  assert.equal(
    quoteChange({ fromPackage: pro, toPackage: basic, days: 10, studentsUsed: 51 }).studentsFit,
    false,
  );
});

test('an add-on is its price + 18% GST, or a total typed when recorded by hand', () => {
  const q = quoteAddon({ addon: topUp });
  assert.equal(q.amountPaise, 58882);
  assert.equal(q.credits, 500);
  const typed = quoteAddon({ addon: topUp, typedTotalPaise: 50000 });
  assert.equal(typed.amountPaise, 50000);
  assert.equal(typed.baseAmountPaise + typed.gstPaise, 50000);
  assert.equal(
    codeOf(() => quoteAddon({ addon: { ...topUp, is_offered: false } })),
    'REQUIRED',
  );
});

test('planEndsAfter: months first, then the days left, keeping to the last day of a short month', () => {
  const at = (iso) => new Date(iso);
  assert.equal(planEndsAfter(at('2027-01-10T06:00:00.000Z'), 3, 0).toISOString(), '2027-04-10T06:00:00.000Z');
  assert.equal(planEndsAfter(at('2027-01-10T06:00:00.000Z'), 1, 5).toISOString(), '2027-02-15T06:00:00.000Z');
  assert.equal(planEndsAfter(at('2027-01-31T06:00:00.000Z'), 1, 0).toISOString(), '2027-02-28T06:00:00.000Z');
  assert.equal(planEndsAfter(at('2027-11-30T06:00:00.000Z'), 3, 0).toISOString(), '2028-02-29T06:00:00.000Z');
  assert.equal(
    planEndsAfter(at('2027-12-15T06:00:00.000Z'), 12, 20).toISOString(),
    '2029-01-04T06:00:00.000Z',
  );
});
