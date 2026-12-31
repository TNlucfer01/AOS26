// AOS26: a paid payment that "Needs a look" is shown to the Owner, who is the
// one to act on it (review of 31 Dec 2026, card 16). Needs a migrated Postgres.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

import { skip, testWorld } from './helpers/world.js';

let w;
let owner;
let academyId;

before(async () => {
  if (skip) return;
  w = await testWorld('look');
  owner = w.asOwner(await w.owner());
  academyId = await w.academy();
  for (const [i, note] of ['Needs a look: paid twice. Refund one.', 'Thank you'].entries()) {
    await w.insert('payments', {
      academy_id: academyId,
      purpose: 'addon',
      amount_paise: 11800,
      method: 'razorpay',
      razorpay_order_id: `${w.stamp}-${i}`,
      status: 'paid',
      paid_at: new Date().toISOString(),
      note,
    });
  }
});
after(() => w?.close());

test('the list, the filter, the file and the Dashboard all say which one', { skip }, async () => {
  const list = (await owner.get(`/payments?academyId=${academyId}`)).body.payments;
  assert.deepEqual(list.map((p) => p.needsLook).filter(Boolean), ['paid twice. Refund one.']);

  const picked = await owner.get(`/payments?academyId=${academyId}&status=needs_look`);
  assert.equal(picked.body.total, 1, JSON.stringify(picked.body));
  // It is still money received, so Paid shows both.
  assert.equal((await owner.get(`/payments?academyId=${academyId}&status=paid`)).body.total, 2);

  const file = (await owner.get(`/payments/export.csv?academyId=${academyId}`)).text;
  assert.equal(file.match(/paid, needs a look/g)?.length, 1);

  assert.ok((await owner.get('/dashboard')).body.paymentsNeedLook >= 1);
});
