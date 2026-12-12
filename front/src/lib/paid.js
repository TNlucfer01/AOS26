// AOS26: how a payment was paid by hand (Figma D-24, D-25), as data and
// words. Kept apart from PaidFields.jsx so that file only exports a component.
import { todayInIndia } from './dates.js';

export const PAID_BY_OPTIONS = [
  { value: '', label: 'Choose…' },
  { value: 'upi', label: 'UPI' },
  { value: 'cash', label: 'Cash' },
  { value: 'bank_transfer', label: 'Bank transfer' },
  { value: 'cheque', label: 'Cheque' },
  { value: 'other', label: 'Other' },
];

export const PAID_BY_WORDS = Object.fromEntries(
  PAID_BY_OPTIONS.filter((o) => o.value).map((o) => [o.value, o.label]),
);

export function emptyPaid() {
  return { paidOn: todayInIndia(), paidBy: '', reference: '' };
}

/** Checks the boxes; returns [body, errors]. */
export function paidToBody(paid) {
  const errors = {};
  if (!paid.paidOn) errors.paidOn = 'Enter the date it was paid.';
  else if (paid.paidOn > todayInIndia()) errors.paidOn = "The date paid can't be in the future.";
  if (!paid.paidBy) errors.paidBy = 'Choose how it was paid.';
  return [{ paidOn: paid.paidOn, paidBy: paid.paidBy, reference: paid.reference }, errors];
}

/** "Razorpay", "By hand · UPI", ... */
export function methodText(p) {
  if (p.method === 'razorpay') return 'Razorpay';
  return p.paidBy ? `By hand · ${PAID_BY_WORDS[p.paidBy]}` : 'By hand';
}
