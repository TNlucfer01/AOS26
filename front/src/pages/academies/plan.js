// AOS26: the rules behind the first-payment boxes (PlanFields.jsx), kept in
// their own file so React's fast refresh keeps working while editing.
import { inputToPaise } from '../../lib/money.js';
import { emptyPaid, paidToBody } from '../../lib/paid.js';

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
    ...emptyPaid(),
    paidBy: 'upi',
    note: '',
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

/**
 * Checks the boxes for a first payment marked paid by hand: the package, months
 * and amount, and how it was paid (lib/paid.js). Returns [body for the API,
 * errors by field].
 */
export function planToBody(plan) {
  const [bought, boughtErrors] = planToLinkBody(plan);
  const [paid, paidErrors] = paidToBody(plan);
  const errors = { ...boughtErrors, ...paidErrors };
  if (errors.amountPaise) errors.amountPaise = 'Enter the amount received in rupees.';
  return [{ ...bought, ...paid, note: plan.note }, errors];
}
