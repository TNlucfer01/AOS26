// AOS26: Undo on a Limit override never takes away what the Academy paid for
// after the change (review of 31 Dec 2026, card 1). Skipped unless AOS26_DB_TEST=1.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { skip, testWorld } from './helpers/world.js';

const DAY = 864e5;
const paid = (ownerId) => ({ paidOn: new Date().toISOString().slice(0, 10), paidBy: 'upi', ownerId });

let world;
let planStore;
let ownerId;
let packageId;
let addonId;

before(async () => {
  if (skip) return;
  world = await testWorld('UND');
  ({ planStore } = await import('../models/plan.model.js'));
  ownerId = await world.owner();
  packageId = Number(
    await world.insert('packages', {
      name: `Basic ${world.stamp}`,
      price_per_month_paise: 50000,
      student_limit: 50,
      credits_per_month: 100,
      sort_order: 900,
    }),
  );
  addonId = Number(
    await world.insert('addons', {
      name: `Extra ${world.stamp}`,
      price_paise: 10000,
      extra_students: 50,
      extra_credits: 500,
      is_offered: true,
    }),
  );
});
after(() => world?.close());

const buy = (academyId, purchase) =>
  planStore.createPayment({ academyId, amountPaise: 59000, ownerId, paid: paid(ownerId), ...purchase });
const renew = (academyId, months = 12) => buy(academyId, { purpose: 'renew', packageId, months });
const limits = async (academyId) =>
  (
    await world.query(`SELECT student_limit, credits_total, plan_ends_at FROM academies WHERE id = $1`, [
      academyId,
    ])
  ).rows[0];

/** An Academy given 10 places, 50 credits and 60 days by the Owner; { academyId, undo(field) }. */
async function academyWithAGift() {
  const academyId = await world.academy({ student_limit: 50, credits_total: 100 });
  const { rows } = await world.query(`SELECT plan_ends_at FROM academies WHERE id = $1`, [academyId]);
  const owner = world.asOwner(ownerId);
  const changed = await owner.post(`/academies/${academyId}/limits`, {
    reason: 'Gift',
    studentLimit: 60,
    creditsLeft: 150,
    planEndsOn: new Date(rows[0].plan_ends_at.getTime() + 60 * DAY).toISOString().slice(0, 10),
  });
  assert.equal(changed.status, 200, JSON.stringify(changed.body));
  const page = async () => (await owner.get(`/academies/${academyId}/limits`)).body.changes;
  const find = async (field) => (await page()).find((c) => c.field === field && !c.isUndo);
  return {
    academyId,
    canUndo: async (field) => (await find(field)).canUndo,
    undo: async (field) => owner.post(`/academies/${academyId}/limits/${(await find(field)).id}/undo`),
  };
}

test('an Add-on bought after the change stays when the change is undone', { skip }, async () => {
  const { academyId, undo } = await academyWithAGift();
  await buy(academyId, { purpose: 'addon', addonId });
  assert.equal((await limits(academyId)).student_limit, 110);

  for (const field of ['student_limit', 'credits_total']) assert.equal((await undo(field)).status, 200);
  const now = await limits(academyId);
  assert.equal(now.student_limit, 100); // the first 50 and the 50 it bought
  assert.equal(now.credits_total, 600); // the first 100 and the 500 it bought
});

test('after a paid renewal the page shows no Undo, and an undo is refused', { skip }, async () => {
  const { academyId, canUndo, undo } = await academyWithAGift();
  await renew(academyId);
  const renewed = await limits(academyId);

  for (const field of ['student_limit', 'credits_total', 'plan_ends_at']) {
    assert.equal(await canUndo(field), false, field);
    const res = await undo(field);
    assert.equal(res.status, 409, field);
    assert.equal(res.body.error.code, 'PLAN_SINCE');
  }
  assert.deepEqual(await limits(academyId), renewed);
});

test('an undo that would leave the Academy over its limit is refused', { skip }, async () => {
  const { academyId, canUndo, undo } = await academyWithAGift();
  await world.students(academyId, 55);
  assert.equal(await canUndo('student_limit'), false);
  const res = await undo('student_limit');
  assert.equal(res.status, 409);
  assert.equal(res.body.error.code, 'STUDENTS_DONT_FIT');
  assert.equal((await limits(academyId)).student_limit, 60);
});
