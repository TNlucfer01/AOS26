// AOS26: an Academy gets what it bought, whatever the Owner edits while the
// payment waits (review of 31 Dec 2026, card 4). Skipped unless AOS26_DB_TEST=1.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { skip, testWorld } from './helpers/world.js';

let world;
let planStore;
let paymentStore;
let packageStore;
let ownerId;
let made = 0;

before(async () => {
  if (skip) return;
  world = await testWorld('SOLD');
  ({ planStore } = await import('../models/plan.model.js'));
  ({ paymentStore } = await import('../models/payment.model.js'));
  ({ packageStore } = await import('../models/package.model.js'));
  ownerId = await world.owner();
});
after(() => world?.close());

const name = () => `Pack ${world.stamp} ${(made += 1)}`;
const pack = async (pricePerMonthPaise, studentLimit, creditsPerMonth) =>
  packageStore.createPackage({ name: name(), pricePerMonthPaise, studentLimit, creditsPerMonth });
const edit = (pkg, pricePerMonthPaise, studentLimit, creditsPerMonth) =>
  packageStore.updatePackage(pkg.id, { name: pkg.name, pricePerMonthPaise, studentLimit, creditsPerMonth });
const academyNow = async (id) =>
  (await world.query(`SELECT student_limit, credits_total FROM academies WHERE id = $1`, [id])).rows[0];

/** Opens a payment that waits on a link; gives back pay(), as Razorpay says it was paid. */
async function sell(academyId, amountPaise, purchase) {
  const id = await planStore.createPayment({ academyId, amountPaise, ownerId, ...purchase });
  const linkId = `plink_${world.stamp}_${id}`;
  await paymentStore.saveRazorpayLink(id, { id: linkId, url: 'https://pay.test/x' });
  return () => paymentStore.recordRazorpayPaid({ linkId, razorpayPaymentId: `pay_${id}`, amountPaise });
}

test('an Add-on edited while its payment waits: the old contents arrive', { skip }, async () => {
  const academyId = await world.academy({ student_limit: 50, credits_total: 100 });
  const sold = { name: name(), pricePaise: 10000, extraStudents: 10, extraCredits: 500, isOffered: true };
  const addon = await packageStore.createAddon(sold);
  const pay = await sell(academyId, 11800, { purpose: 'addon', addonId: addon.id });
  await packageStore.updateAddon(addon.id, { ...sold, extraStudents: 1, extraCredits: 200 });
  assert.equal(await pay(), 'paid');
  assert.deepEqual(await academyNow(academyId), { student_limit: 60, credits_total: 600 });
});

test('a Package edited while a renewal waits: the plan it bought starts', { skip }, async () => {
  const academyId = await world.academy({ student_limit: 50, credits_total: 0 });
  const pkg = await pack(50000, 40, 100);
  const pay = await sell(academyId, 177000, { purpose: 'renew', packageId: pkg.id, months: 3 });
  await edit(pkg, 90000, 20, 10);
  assert.equal(await pay(), 'paid');
  assert.deepEqual(await academyNow(academyId), { student_limit: 40, credits_total: 300 });
  const { rows } = await world.query(
    `SELECT price_per_month_paise, credits_granted FROM subscriptions WHERE academy_id = $1`,
    [academyId],
  );
  assert.deepEqual(rows, [{ price_per_month_paise: 50000, credits_granted: 300 }]);
});

test('a Package change waits too: the places it sold count, and are given', { skip }, async () => {
  const academyId = await world.academy();
  const [basic, big] = [await pack(50000, 20, 100), await pack(100000, 60, 200)];
  await (
    await sell(academyId, 59000, { purpose: 'renew', packageId: basic.id, months: 1 })
  )();
  await world.students(academyId, 20);
  const pay = await sell(academyId, 59000, { purpose: 'upgrade', packageId: big.id, creditsDelta: 100 });
  await edit(big, 100000, 10, 200);
  assert.equal(await pay(), 'paid');
  assert.equal((await academyNow(academyId)).student_limit, 60);
});

// D-27: a price change counts for current academies only from their renewal.
test('a Package change is priced from what the Academy pays, not today’s price', { skip }, async () => {
  const academyId = await world.academy({ plan_ends_at: null });
  const [basic, big] = [await pack(50000, 20, 100), await pack(100000, 60, 200)];
  await (
    await sell(academyId, 59000, { purpose: 'renew', packageId: basic.id, months: 1 })
  )();
  const quote = async () =>
    (
      await world
        .asOwner(ownerId)
        .get(`/quote?purchase=change_package&academyId=${academyId}&packageId=${big.id}`)
    ).body.quote;
  const before = await quote();
  assert.ok(before.amountPaise > 0, JSON.stringify(before));
  await edit(basic, 90000, 20, 190);
  const later = await quote();
  assert.deepEqual([later.amountPaise, later.credits], [before.amountPaise, before.credits]);
});

test(
  'a Package edited while a change to it waits: the credits a month it sold are kept',
  { skip },
  async () => {
    const academyId = await world.academy({ plan_ends_at: null });
    const [basic, big] = [await pack(50000, 20, 100), await pack(100000, 60, 200)];
    await (
      await sell(academyId, 59000, { purpose: 'renew', packageId: basic.id, months: 1 })
    )();
    const pay = await sell(academyId, 59000, { purpose: 'upgrade', packageId: big.id, creditsDelta: 100 });
    await edit(big, 100000, 60, 290);
    assert.equal(await pay(), 'paid');
    const { rows } = await world.query(
      `SELECT credits_per_month FROM subscriptions WHERE academy_id = $1 ORDER BY id DESC LIMIT 1`,
      [academyId],
    );
    assert.equal(rows[0].credits_per_month, 200);
  },
);
