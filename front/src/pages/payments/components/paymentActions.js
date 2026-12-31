// AOS26: what the owner can do with one payment, and what the page says after
// it. Pure, so it is tested without a browser; the dialogs are in
// usePaymentActions.jsx (card 28).

/**
 * The actions a payment's row offers, in order. The server says which there are
 * (payment.actions), and why one is refused now (D-70).
 */
export function paymentActions(payment) {
  return [...['markPaid', 'link', 'cancel'].filter((kind) => payment.actions[kind]), 'details'];
}

/** The page's message after an action, or null when the dialog said it all. */
export const PAYMENT_DONE = {
  markPaid: 'Marked as paid.',
  cancel: 'Payment cancelled.',
};
