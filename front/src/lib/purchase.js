// AOS26: what a plan purchase sends to the server: a renewal, a Package change, an
// Add-on, and "Record payment" for a new Add-on. The Quote shown goes back as
// expectedAmountPaise, and how it was paid goes along when it is paid now.
import { paidToBody } from './paid.js';

/**
 * @param {object} fields what is bought, e.g. { packageId: 2, months: 3 }
 * @param {object} options
 * @param {{ amountPaise: number } | null} [options.quote] the Quote shown; null when nothing is priced now
 * @param {object | null} [options.paid] the PaidFields boxes when it is paid now, else null
 * @param {boolean} [options.recordsPayment] the request is the payment itself, so how it
 *   was paid is not under markPaid
 * @returns {[object, Record<string, string>]} [body for the API, errors by box]
 */
export function purchaseBody(fields, { quote = null, paid = null, recordsPayment = false } = {}) {
  const body = { ...fields };
  if (quote) body.expectedAmountPaise = quote.amountPaise;
  if (!paid) return [body, {}];
  const [howPaid, errors] = paidToBody(paid);
  return [recordsPayment ? { ...body, ...howPaid } : { ...body, markPaid: howPaid }, errors];
}
