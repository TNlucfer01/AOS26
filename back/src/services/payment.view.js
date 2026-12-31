// AOS26: a payment as the Owner website gets it, and its receipt number.

import { CANCELLED_BY_OWNER, needsLookReason } from '../models/payment.model.js';
import { paymentWords } from './words.js';

export function paymentOut(row) {
  return {
    id: Number(row.id),
    academyId: Number(row.academy_id),
    academyName: row.academy_name,
    purpose: row.purpose,
    description: paymentWords(row),
    packageName: row.package_name ?? null,
    months: row.months ?? null,
    addonName: row.addon_name ?? null,
    baseAmountPaise: row.base_amount_paise ?? null,
    gstPaise: row.gst_paise ?? null,
    amountPaise: row.amount_paise,
    status: row.status, // pending | paid | failed
    cancelled: row.status === 'failed' && Boolean(row.note?.startsWith(CANCELLED_BY_OWNER)),
    needsLook: needsLookReason(row), // why, in words, or null
    method: row.method, // manual | razorpay
    paidBy: row.paid_by ?? null,
    reference: row.reference,
    note: row.note,
    razorpayPaymentId: row.razorpay_payment_id,
    razorpayLinkUrl: row.razorpay_link_url ?? null,
    paidAt: row.paid_at,
    createdAt: row.created_at,
  };
}

/**
 * The receipt number of a paid payment: MT-R- and the payment's id, padded
 * to 6 digits (MT-R-000042). The id never changes and is never reused, so
 * the same payment always prints the same number. Waiting or failed
 * payments have no receipt.
 */
export function receiptNumber(payment) {
  if (payment.status !== 'paid') return null;
  return `MT-R-${String(payment.id).padStart(6, '0')}`;
}
