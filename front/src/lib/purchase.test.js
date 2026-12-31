// AOS26: what each plan purchase sends (review card 46).
import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyPaid } from './paid.js';
import { purchaseBody } from './purchase.js';

const quote = { amountPaise: 118000 };
const paid = { ...emptyPaid(), paidOn: '2026-12-01', paidBy: 'upi', reference: 'UPI 1' };
const howPaid = { paidOn: '2026-12-01', paidBy: 'upi', reference: 'UPI 1', proofImage: undefined };

test('paid now: the price shown and how it was paid', () => {
  assert.deepEqual(purchaseBody({ packageId: 2, months: 3 }, { quote, paid }), [
    { packageId: 2, months: 3, expectedAmountPaise: 118000, markPaid: howPaid },
    {},
  ]);
});

test('paid later: only the price shown', () => {
  assert.deepEqual(purchaseBody({ addonId: 5 }, { quote }), [
    { addonId: 5, expectedAmountPaise: 118000 },
    {},
  ]);
});

test('a change at the next renewal has no price and nothing to pay', () => {
  const next = { packageId: 2, when: 'next_renewal' };
  assert.deepEqual(purchaseBody(next), [next, {}]);
});

test('Record payment is the payment itself', () => {
  assert.deepEqual(purchaseBody({ academyId: 7, addonId: 5 }, { quote, paid, recordsPayment: true }), [
    { academyId: 7, addonId: 5, expectedAmountPaise: 118000, ...howPaid },
    {},
  ]);
});

test('a box that was not filled in is named', () => {
  const [, errors] = purchaseBody({ addonId: 5 }, { quote, paid: { ...paid, paidBy: '' } });
  assert.deepEqual(Object.keys(errors), ['paidBy']);
});
