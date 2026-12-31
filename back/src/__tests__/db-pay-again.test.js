// AOS26: a payment that is still waiting can be paid after the app was closed,
// or from another phone (review of 31 Dec 2026, card 73). A fake Razorpay
// (razorpay.fetch), so nothing leaves this computer. Needs a migrated Postgres.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

import { config } from '../config/env.js';
import { razorpay } from '../services/razorpay.service.js';
import { skip, testWorld } from './helpers/world.js';

let w;
let status = 'created';
before(async () => {
  if (skip) return;
  w = await testWorld('payagain');
  Object.assign(config.razorpay, { keyId: 'rzp_test_x', keySecret: 'secret' });
  let made = 0;
  razorpay.fetch = async (url, { method }) => {
    const id =
      method === 'GET'
        ? url.split('/').at(-1)
        : `${url.endsWith('/orders') ? 'order' : 'plink'}_${w.stamp}_${(made += 1)}`;
    return { ok: true, json: async () => ({ id, short_url: `https://rzp.io/i/${id}`, status, items: [] }) };
  };
});
after(() => w?.close());

for (const inApp of [true, false]) {
  const way = inApp ? "Razorpay's checkout" : 'a link';
  test(`a waiting payment says how to pay it: ${way}`, { skip }, async () => {
    const id = await w.academy();
    const academy = w.asAcademy(id);
    const addonId = Number(
      await w.insert('addons', { name: `Extra ${w.stamp}`, price_paise: 10000, extra_students: 10 }),
    );
    const pay = await academy.post('/plan/addons', { addonId, expectedAmountPaise: 11800, inApp });
    assert.equal(pay.status, 201, JSON.stringify(pay.body));
    const { paymentId, url, amountPaise, checkout } = pay.body;

    const { payment } = (await academy.get(`/payments/${paymentId}`)).body;
    assert.equal(payment.state, 'waiting');
    assert.deepEqual(payment.payLink, { paymentId, url, amountPaise, ...(checkout && { checkout }) });
    assert.equal(Boolean(payment.payLink.checkout), inApp);

    await w.query(`UPDATE payments SET status = 'failed' WHERE id = $1`, [paymentId]);
    assert.equal(
      (await academy.get(`/payments/${paymentId}`)).body.payment.payLink,
      null,
      'nothing left to pay',
    );
  });
}

// The Owner edits the Package or Add-on while a payment waits, at the same price.
// The old link sells the old contents, so it must not be given for the new ones.
test('a renewal that would give something else now is not the one that waits', { skip }, async () => {
  const { packageStore } = await import('../models/package.model.js');
  const pack = {
    name: `Basic ${w.stamp}`,
    pricePerMonthPaise: 50000,
    studentLimit: 40,
    creditsPerMonth: 100,
  };
  const { id: packageId } = await packageStore.createPackage(pack);
  const academyId = await w.academy();
  await w.insert('subscriptions', {
    academy_id: academyId,
    package_id: packageId,
    months: 1,
    price_per_month_paise: 50000,
    total_paise: 59000,
    starts_at: new Date(),
    ends_at: new Date(Date.now() + 86_400_000),
    credits_granted: 100,
  });
  const academy = w.asAcademy(academyId);
  const renew = () =>
    academy.post('/plan/renew', { months: 1, packageId: Number(packageId), expectedAmountPaise: 59000 });
  const first = await renew();
  assert.equal(first.status, 201, JSON.stringify(first.body));
  assert.equal((await renew()).body.paymentId, first.body.paymentId, 'nothing changed: the same payment');

  await packageStore.updatePackage(packageId, { ...pack, creditsPerMonth: 500 });
  const second = await renew();
  assert.deepEqual([second.status, second.body.error?.code], [409, 'PENDING_EXISTS']);
});

test('an Add-on that would give something else now gets a payment of its own', { skip }, async () => {
  const { packageStore } = await import('../models/package.model.js');
  const addon = {
    name: `Places ${w.stamp}`,
    pricePaise: 10000,
    extraStudents: 10,
    extraCredits: 0,
    isOffered: true,
  };
  const { id: addonId } = await packageStore.createAddon(addon);
  const academy = w.asAcademy(await w.academy());
  const buy = async () =>
    (await academy.post('/plan/addons', { addonId: Number(addonId), expectedAmountPaise: 11800 })).body
      .paymentId;
  const first = await buy();
  assert.equal(await buy(), first);

  await packageStore.updateAddon(addonId, { ...addon, extraStudents: 20 });
  const second = await buy();
  const { rows } = await w.query(`SELECT sold_students FROM payments WHERE id = $1`, [second]);
  assert.deepEqual([second === first, rows[0].sold_students], [false, 20]);
});
