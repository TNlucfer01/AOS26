// AOS26: how a payment was paid by hand (Figma D-24, D-25): the starting values,
// the checks, and the words. Every form with PaidFields.jsx uses these: a first
// payment, a renewal, an add-on and a competition fee (card 29).
import { todayInIndia } from './dates.js';

export const PAID_BY_OPTIONS = [
  { value: '', label: 'Choose…' },
  { value: 'upi', label: 'UPI' },
  { value: 'cash', label: 'Cash' },
  { value: 'bank_transfer', label: 'Bank transfer' },
  { value: 'cheque', label: 'Cheque' },
  { value: 'other', label: 'Other' },
];

export const PAID_BY_WORDS = Object.fromEntries(
  PAID_BY_OPTIONS.filter((o) => o.value).map((o) => [o.value, o.label]),
);

export function emptyPaid() {
  return { paidOn: todayInIndia(), paidBy: '', reference: '', proofImage: '' };
}

/** Checks the boxes. Returns [body for the API, errors by field]. */
export function paidToBody(paid) {
  const errors = {};
  if (!paid.paidOn) errors.paidOn = 'Enter the date it was paid.';
  else if (paid.paidOn > todayInIndia()) errors.paidOn = "The date paid can't be in the future.";
  if (!paid.paidBy) errors.paidBy = 'Choose how it was paid.';
  return [
    {
      paidOn: paid.paidOn,
      paidBy: paid.paidBy,
      reference: paid.reference,
      proofImage: paid.proofImage || undefined,
    },
    errors,
  ];
}

/** "Razorpay", "By hand · UPI", ... or "—": nobody paid it (a payment is saved as manual until it gets a link). */
export function methodText(p) {
  if (p.method === 'razorpay') return 'Razorpay';
  if (p.status !== 'paid') return '—';
  return p.paidBy ? `By hand · ${PAID_BY_WORDS[p.paidBy]}` : 'By hand';
}

/**
 * Shrinks a picture the owner picked (a UPI screenshot, a cheque photo) to at
 * most 1200 px on its longest side and turns it into a JPEG data URL.
 * Why shrink: phone photos are 3-5 MB; the API only accepts small pictures.
 */
export function shrinkImage(file, maxSide = 1200) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      resolve(canvas.toDataURL('image/jpeg', 0.8));
    };
    img.onerror = () => reject(new Error("That file isn't a picture we can read."));
    img.src = url;
  });
}
