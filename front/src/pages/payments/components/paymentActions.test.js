// AOS26: which actions a payment's row offers (card 28).
import test from 'node:test';
import assert from 'node:assert/strict';
import { PAYMENT_DONE, paymentActions } from './paymentActions.js';

test('a waiting payment can be settled; a paid one only looked at', () => {
  const actions = {
    cancel: { ok: true },
    link: { ok: false, reason: 'Paid in the app.' },
    markPaid: { ok: true },
  };
  assert.deepEqual(paymentActions({ actions }), ['markPaid', 'link', 'cancel', 'details']);
  assert.deepEqual(paymentActions({ actions: {} }), ['details']);
});

test('settling a payment always says so', () => {
  assert.equal(PAYMENT_DONE.markPaid, 'Marked as paid.');
  assert.equal(PAYMENT_DONE.cancel, 'Payment cancelled.');
});
