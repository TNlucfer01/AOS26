// AOS26: a renewal on another package needs the students to fit it, when it is
// quoted and again when it is paid (review of 31 Dec 2026, card 8). Skipped
// unless AOS26_DB_TEST=1.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { skip, testWorld } from './helpers/world.js';

let world;
let planStore;
let ownerId;
let owner;
let big;
let small;

before(async () => {
  if (skip) return;
  world = await testWorld('FIT');
  ({ planStore } = await import('../models/plan.model.js'));
  ownerId = await world.owner();
  owner = world.asOwner(ownerId);
  const pack = (name, limit, order) =>
    world
      .insert('packages', {
        name: `${name} ${world.stamp}`,
        price_per_month_paise: 50000,
        student_limit: limit,
        credits_per_month: 100,
        sort_order: order,
      })
      .then(Number);
  big = await pack('Big', 50, 910);
  small = await pack('Small', 10, 911);
});
after(() => world?.close());

const paid = () => ({ paidOn: new Date().toISOString().slice(0, 10), paidBy: 'upi' });

/** An Academy on the package of 50, with this many students. */
async function academyWith(students) {
  const academyId = await world.academy();
  await planStore.createPayment({
    academyId,
    purpose: 'renew',
    packageId: big,
    months: 1,
    amountPaise: 59000,
    ownerId,
    paid: { ...paid(), ownerId },
  });
  await world.students(academyId, students);
  return academyId;
}

const quote = (academyId, packageId) =>
  owner.get(`/quote?purchase=renew&academyId=${academyId}&packageId=${packageId}&months=1`);
const renew = (academyId, packageId, more = {}) =>
  owner.post(`/academies/${academyId}/renew`, { packageId, months: 1, expectedAmountPaise: 59000, ...more });
const limitOf = async (id) =>
  (await world.query(`SELECT student_limit FROM academies WHERE id = $1`, [id])).rows[0].student_limit;

test('13 students can’t be renewed on a package of 10', { skip }, async () => {
  const academyId = await academyWith(13);
  assert.equal((await quote(academyId, small)).body.quote.studentsFit, false);
  const res = await renew(academyId, small, { markPaid: paid() });
  assert.equal(res.status, 409, JSON.stringify(res.body));
  assert.equal(res.body.error.code, 'STUDENTS_DONT_FIT');
  assert.equal(await limitOf(academyId), 50);

  // In the Academy app too, when it is the package set for the next renewal.
  await planStore.setNextPackage(academyId, small);
  const inApp = await world.asAcademy(academyId).get('/plan/renew');
  assert.equal(inApp.status, 409, JSON.stringify(inApp.body));
  assert.match(inApp.body.error.message, /^You have 13 students and your next package/);
});

test('students added while the renewal waits: it is kept for a look, nothing changes', { skip }, async () => {
  const academyId = await academyWith(10);
  const res = await renew(academyId, small);
  assert.equal(res.status, 201, JSON.stringify(res.body));
  await world.student(academyId);
  const done = await owner.post(`/payments/${res.body.payment.id}/mark-paid`, paid());
  assert.equal(done.status, 200, JSON.stringify(done.body));
  assert.match(done.body.payment.note, /Needs a look: .*the plan was not renewed/);
  assert.equal(await limitOf(academyId), 50);
});

test('an Academy over its limit can still renew on the package it has', { skip }, async () => {
  const academyId = await academyWith(51);
  assert.equal((await quote(academyId, big)).body.quote.studentsFit, true);
  const res = await renew(academyId, big, { markPaid: paid() });
  assert.equal(res.status, 201, JSON.stringify(res.body));
});
