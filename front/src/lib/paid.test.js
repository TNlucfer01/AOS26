// AOS26: the checks on "how it was paid", for every form that asks it (card 29).
import test from 'node:test';
import assert from 'node:assert/strict';
import { PAID_BY_WORDS, emptyPaid, methodText, paidToBody } from './paid.js';
import { PAID_BY_WORDS as SERVER_WORDS, paidWithWords } from '../../../back/src/services/words.js';
import { planToBody, planToLinkBody } from '../pages/academies/plan.js';

const paid = { ...emptyPaid(), paidOn: '2026-12-01', paidBy: 'upi', reference: 'UPI-1' };
const wrong = ([, errors]) => Object.keys(errors).sort();

test('a filled in payment passes, with only what the API needs', () => {
  const [body, errors] = paidToBody({ ...paid, somethingElse: 1 });
  assert.deepEqual(errors, {});
  assert.deepEqual(body, { paidOn: '2026-12-01', paidBy: 'upi', reference: 'UPI-1', proofImage: undefined });
});

test('refused: no date, a date in the future, or not how it was paid', () => {
  assert.deepEqual(wrong(paidToBody({ ...paid, paidOn: '' })), ['paidOn']);
  assert.deepEqual(wrong(paidToBody({ ...paid, paidOn: '2999-01-01' })), ['paidOn']);
  assert.deepEqual(wrong(paidToBody(emptyPaid())), ['paidBy']);
});

test('a first payment has the same checks, and its package and amount', () => {
  const plan = { ...paid, packageId: '2', months: '3', amount: '3540', note: 'Half by cash' };
  assert.deepEqual(planToBody(plan), [
    { packageId: 2, months: 3, amountPaise: 354000, ...paidToBody(paid)[0], note: 'Half by cash' },
    {},
  ]);
  const nothing = { ...emptyPaid(), paidOn: '', packageId: '', months: '3', amount: '' };
  assert.deepEqual(wrong(planToBody(nothing)), ['amountPaise', 'packageId', 'paidBy', 'paidOn']);
  assert.deepEqual(wrong(planToLinkBody(nothing)), ['amountPaise', 'packageId'], 'a link asks no more');
});

test('an unpaid payment never says it was paid by hand', () => {
  assert.equal(methodText({ method: 'manual', status: 'failed', paidBy: null }), '—');
  assert.equal(methodText({ method: 'manual', status: 'paid', paidBy: 'upi' }), 'By hand · UPI');
  assert.equal(methodText({ method: 'razorpay', status: 'failed' }), 'Razorpay');
});

test('the server says how a payment was paid in the same words, on the receipt (D-91)', () => {
  assert.deepEqual(PAID_BY_WORDS, SERVER_WORDS);
  const ways = [{ method: 'razorpay' }, { method: 'manual' }, { method: 'manual', paidBy: 'cheque' }];
  for (const p of ways) {
    const onReceipt = paidWithWords({ method: p.method, paid_by: p.paidBy });
    assert.equal(onReceipt, methodText({ ...p, status: 'paid' }));
  }
});
