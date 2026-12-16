// AOS26: the rules behind the first-payment boxes (PlanFields.jsx), kept in
// their own file so React's fast refresh keeps working while editing.
import { inputToPaise } from '../../lib/money.js';
import { todayInIndia } from '../../lib/dates.js';

export const PLAN_MONTHS = [1, 3, 6, 12];

/** Starting values. Picks the first package that can be sold. The amount
 * is filled in from the server's Quote (PlanFields.jsx). */
export function emptyPlan(packages) {
  const first = packages.find(isReady);
  return {
    packageId: first ? String(first.id) : '',
    months: '3',
    amount: '',
    amountTouched: false, // once the owner types an amount, stop filling it in
    paidOn: todayInIndia(),
    paidBy: 'upi',
    reference: '',
    note: '',
    proofImage: null,
  };
}

/** Can the package be sold now? The server decides (not retired, price and limits set). */
export function isReady(p) {
  return Boolean(p.usable);
}

/**
 * Checks the boxes for a first payment sent as a payment link: only the
 * package, months and amount to pay. Returns [body for the API, errors by field].
 */
export function planToLinkBody(plan) {
  const body = {
    packageId: Number(plan.packageId),
    months: Number(plan.months),
    amountPaise: inputToPaise(plan.amount),
  };
  const errors = {};
  if (!plan.packageId) errors.packageId = 'Choose a package.';
  if (body.amountPaise === null) errors.amountPaise = 'Enter the amount to pay in rupees.';
  return [body, errors];
}

/** Checks the boxes. Returns [body for the API, errors by field]. */
export function planToBody(plan) {
  const body = {
    packageId: Number(plan.packageId),
    months: Number(plan.months),
    amountPaise: inputToPaise(plan.amount),
    paidOn: plan.paidOn,
    paidBy: plan.paidBy,
    reference: plan.reference,
    note: plan.note,
    proofImage: plan.proofImage || null,
  };
  const errors = {};
  if (!plan.packageId) errors.packageId = 'Choose a package.';
  if (body.amountPaise === null) errors.amountPaise = 'Enter the amount received in rupees.';
  if (!plan.paidOn) errors.paidOn = 'Enter the date it was paid.';
  else if (plan.paidOn > todayInIndia()) errors.paidOn = 'The date paid can’t be in the future.';
  if (!plan.paidBy) errors.paidBy = 'Choose how it was paid.';
  return [body, errors];
}
