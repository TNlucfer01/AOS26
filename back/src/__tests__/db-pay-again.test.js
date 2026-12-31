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
