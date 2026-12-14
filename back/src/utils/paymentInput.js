// AOS26: what the owner types when marking a payment paid by hand, checked
// the same way for plans, add-ons, first payments and competition fees.
// Shared by the controllers so none of them imports another (no cycles).

import { AppError } from './httpError.js';
import { isoDate, optionalText } from './validate.js';

export const PLAN_MONTHS = [1, 3, 6, 12]; // D-36
export const PAID_BY = ['cash', 'upi', 'bank_transfer', 'cheque', 'other'];

export function todayInIndia() {
  return new Date(Date.now() + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 10);
}
/** How a payment marked by hand came in. */
export function paidInput(b = {}) {
  const paidOn = isoDate(b.paidOn, 'paidOn', { label: 'Paid on' });
  if (paidOn > todayInIndia()) {
    throw new AppError(400, 'INVALID_DATE', "The date paid can't be in the future.", 'paidOn');
  }
  if (!PAID_BY.includes(b.paidBy)) throw new AppError(400, 'REQUIRED', 'Choose how it was paid.', 'paidBy');
  return {
    paidOn,
    paidBy: b.paidBy,
    reference: optionalText(b.reference, 'reference', { max: 100 }),
    note: optionalText(b.note, 'note', { max: 300 }),
    proofImage: proofImageInput(b.proofImage),
  };
}

// The proof picture is optional. It must be a JPEG/PNG data URL under ~2 MB.
function proofImageInput(v) {
  if (v === undefined || v === null || v === '') return null;
  if (typeof v !== 'string' || !/^data:image\/(jpeg|png);base64,/.test(v) || v.length > 2_000_000) {
    throw new AppError(
      400,
      'INVALID_IMAGE',
      'The proof picture must be a JPG or PNG under 1.5 MB.',
      'proofImage',
    );
  }
  return v;
}
