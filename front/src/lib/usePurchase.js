// AOS26: the one form behind every plan purchase (see purchase.js): the Quote, paid
// now or later, the save, and the new Quote when the price changed in between.
import { useState } from 'react';
import { api } from '../api/client.js';
import { emptyPaid } from './paid.js';
import { purchaseBody } from './purchase.js';
import { isPriceChanged, useQuote } from './quote.js';
import { useFormSubmit } from './useFormSubmit.js';

/**
 * @param {object | null} quoteFor what to price (useQuote), or null when nothing is picked yet
 * @param {(answer: object) => void} onDone gets the server's answer
 * @returns the Quote, the form's errors, `payment` for <PaidNow>, and buy(path, fields, options):
 *   options.priced   false when it costs nothing now, so no price is sent
 *   options.toPay    false when there is nothing to pay
 *   options.missing  errors by box the caller found itself
 *   options.recordsPayment  see purchaseBody
 */
export function usePurchase(quoteFor, onDone) {
  const { quote, error: quoteError, reload } = useQuote(quoteFor);
  // "expectedAmountPaise" is not a box, so show it on top.
  const { errors, setErrors, problem, saving, submit } = useFormSubmit({
    mapField: (field) => (field === 'expectedAmountPaise' ? null : field),
  });
  const [payNow, setPayNow] = useState(true);
  const [paid, setPaid] = useState(emptyPaid);

  async function buy(path, fields, { priced = true, toPay = true, missing = {}, recordsPayment } = {}) {
    const [body, found] = purchaseBody(fields, {
      quote: priced ? quote : null,
      paid: toPay && payNow ? paid : null,
      recordsPayment,
    });
    const wrong = { ...found, ...missing };
    setErrors(wrong);
    if (Object.keys(wrong).length) return;
    const { ok, value, error } = await submit(() => api(path, { method: 'POST', body }));
    if (ok) onDone(value);
    else if (isPriceChanged(error)) reload();
  }

  return {
    quote,
    quoteError,
    errors,
    problem,
    saving,
    buy,
    payment: { payNow, setPayNow, paid, setPaid, errors },
  };
}
