// AOS26: how the Academy app words one of its payments (app #15, A-17, shared
// later by plan payments). Pure, so it is tested without Postgres.

import { NEEDS_LOOK } from '../models/payment.model.js';

/**
 * waiting: the link is open, the webhook hasn't come yet.
 * paid:    settled (for a competition fee, the entries are paid).
 * needs_look: paid, but too late to apply; Markitech checks it by hand.
 * failed:  cancelled or replaced; nothing was taken for it.
 */
export function academyPaymentState(row) {
  if (row.status === 'pending') {
    return { state: 'waiting', words: 'Waiting for payment', done: false };
  }
  if (row.status === 'paid' && typeof row.note === 'string' && row.note.startsWith(NEEDS_LOOK)) {
    return {
      state: 'needs_look',
      words: 'Paid. Markitech will check this payment and contact you.',
      done: true,
    };
  }
  if (row.status === 'paid') return { state: 'paid', words: 'Paid', done: true };
  return { state: 'failed', words: 'This payment was cancelled. Nothing was taken for it.', done: true };
}

export function academyPaymentOut(row) {
  const { state, words, done } = academyPaymentState(row);
  return {
    id: Number(row.id),
    purpose: row.purpose,
    amountPaise: Number(row.amount_paise),
    competitionId: row.competition_id == null ? null : Number(row.competition_id),
    state,
    stateWords: words,
    done,
    paidAt: row.paid_at ?? null,
  };
}
