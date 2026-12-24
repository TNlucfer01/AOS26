// AOS26: which actions a payment's row offers (card 28).
import test from 'node:test';
import assert from 'node:assert/strict';
import { PAYMENT_DONE, paymentActions } from './paymentActions.js';

test('a waiting payment can be settled; a paid one only looked at', () => {
  assert.deepEqual(paymentActions({ status: 'pending', purpose: 'renewal' }), [
    'markPaid',
    'link',
    'cancel',
    'details',
  ]);
  assert.deepEqual(paymentActions({ status: 'paid', purpose: 'renewal' }), ['details']);
});

test('a competition fee is not cancelled from the payments list', () => {
  assert.ok(!paymentActions({ status: 'pending', purpose: 'competition_fee' }).includes('cancel'));
});

test('settling a payment always says so', () => {
  assert.equal(PAYMENT_DONE.markPaid, 'Marked as paid.');
  assert.equal(PAYMENT_DONE.cancel, 'Payment cancelled.');
});
