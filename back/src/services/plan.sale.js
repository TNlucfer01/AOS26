// AOS26: selling an add-on to an Academy: the price and the rules (plan.quote.js,
// plan.purchase.js), then the payment. "Buy add-on" on the academy page and
// "Record payment" on the Payments page both come here.

import { packageStore } from '../models/package.model.js';
import { planStore } from '../models/plan.model.js';
import { paidInput } from '../utils/paymentInput.js';
import { wholeNumber } from '../utils/validate.js';
import { assertCan } from './academy.standing.js';
import { addonPurchase } from './plan.purchase.js';
import { quoteAddon } from './plan.quote.js';

/**
 * @param {object} sale
 * @param {object} sale.academy from academyStore.findById
 * @param {number} sale.addonId
 * @param {number} [sale.expectedAmountPaise] the total the owner was shown
 * @param {object} [sale.markPaid] how it was paid by hand; without it, it waits
 * @param {string} sale.ownerId
 * @returns {Promise<object>} the payment row
 */
export async function sellAddon({ academy, addonId, expectedAmountPaise, markPaid, ownerId }) {
  assertCan(academy, 'buyAddon');
  const addon = Number.isInteger(addonId) ? await packageStore.findAddon(addonId) : undefined;
  quoteAddon({ addon }); // the add-on is checked first
  const paid = markPaid ? paidInput(markPaid) : null;
  // A total typed when it is recorded by hand on the Payments page is kept.
  const typedTotalPaise =
    markPaid && markPaid.amountPaise !== undefined
      ? wholeNumber(markPaid.amountPaise, 'amountPaise', { label: 'Amount' })
      : undefined;
  const purchase = addonPurchase({
    academyId: Number(academy.id),
    addon,
    typedTotalPaise,
    expectedAmountPaise,
  });
  const paymentId = await planStore.createPayment({ ...purchase, ownerId, paid });
  return planStore.findPayment(paymentId);
}
