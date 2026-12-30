// AOS26: what the owner can do with one payment, and what the page says after
// it. Pure, so it is tested without a browser; the dialogs are in
// usePaymentActions.jsx (card 28).

/** The actions a payment's row offers, in order. */
export function paymentActions(payment) {
  if (payment.status !== 'pending') return ['details'];
  // A competition fee goes with its entries, so it isn't cancelled from here.
  return payment.purpose === 'competition_fee'
    ? ['markPaid', 'link', 'details']
    : ['markPaid', 'link', 'cancel', 'details'];
}

/** The page's message after an action, or null when the dialog said it all. */
export const PAYMENT_DONE = {
  markPaid: 'Marked as paid.',
  cancel: 'Payment cancelled.',
};
