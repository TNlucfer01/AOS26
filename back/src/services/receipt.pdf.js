// AOS26: the receipt of a paid payment as a one-page PDF, for the Academy app's
// "Download receipt" (D-91). It says what the owner website's printed receipt
// says (front/src/pages/payments/ReceiptPage.jsx): change the two together.

import { fileURLToPath } from 'node:url';
import PDFDocument from 'pdfkit';
import { GST_PERCENT } from '../utils/gst.js';
import { dayWords } from '../utils/indiaTime.js';
import { receiptNumber } from './payment.view.js';
import { rupees } from './paymentLink.service.js';
import { paidWithWords, paymentWords } from './words.js';

const asset = (path) => fileURLToPath(new URL(`../assets/${path}`, import.meta.url));
const LOGO = asset('logo.png');
// Noto Sans has the ₹ sign; a PDF's built-in fonts don't. Free to use (fonts/OFL.txt).
const FONTS = {
  regular: asset('fonts/NotoSans-Regular.ttf'),
  bold: asset('fonts/NotoSans-SemiBold.ttf'),
  tamil: asset('fonts/NotoSansTamil-Regular.ttf'),
};

const INK = '#0f172a';
const GREY = '#475569';
const LEFT = 56;
const RIGHT = 539;
const VALUES = LEFT + 140; // where the second column starts

/** What the receipt says, from planStore.findPaymentDetail. */
export function receiptContent({ payment: p, plan }) {
  const rows = [{ label: 'For', value: paymentWords(p) }];
  if (plan) {
    const days = `${dayWords(plan.starts_at)} to ${dayWords(plan.ends_at)}`;
    rows.push({ label: 'Plan', value: `${plan.package_name}, ${days}` });
  }
  rows.push({ label: 'Paid by', value: paidWithWords(p) });
  rows.push({ label: 'Reference', value: p.razorpay_payment_id ?? p.reference ?? '—' });
  const amount = { label: 'Amount paid', value: rupees(p.amount_paise), font: 'bold' };
  // Payments from before migration 010 have no base and GST saved.
  if (p.base_amount_paise !== null && p.gst_paise !== null) {
    amount.small = `${rupees(p.base_amount_paise)} base + ${rupees(p.gst_paise)} GST (${GST_PERCENT}%)`;
  }
  rows.push(amount);
  return {
    number: receiptNumber(p),
    date: dayWords(p.paid_at),
    from: [p.academy_name, p.academy_owner_name, p.academy_address].filter(Boolean),
    contact: [p.academy_phone, p.academy_email].filter(Boolean).join(' · '),
    rows,
  };
}

/** The receipt as PDF bytes. */
export async function receiptPdf(detail) {
  const r = receiptContent(detail);
  const doc = new PDFDocument({ size: 'A4', margin: LEFT, info: { Title: `Receipt ${r.number}` } });
  for (const [name, file] of Object.entries(FONTS)) doc.registerFont(name, file);

  const rule = (y, color) => doc.moveTo(LEFT, y).lineTo(RIGHT, y).strokeColor(color).stroke();
  /** Writes a line at x, y in Noto Sans, with any Tamil in it in Noto Sans Tamil. */
  const write = (text, x, y, { size = 10.5, color = INK, font = 'regular' } = {}) => {
    doc.fontSize(size).fillColor(color);
    const parts = text.match(/\p{Script=Tamil}+|\P{Script=Tamil}+/gu) ?? [];
    parts.forEach((part, i) => {
      doc.font(/\p{Script=Tamil}/u.test(part) ? 'tamil' : font);
      const options = { width: RIGHT - x, continued: i < parts.length - 1 };
      if (i === 0) doc.text(part, x, y, options);
      else doc.text(part, options);
    });
  };

  doc.image(LOGO, LEFT, 56, { height: 44 });
  write('Abacus Online', LEFT + 58, 58, { size: 15, font: 'bold' });
  write('by Markitech', LEFT + 58, doc.y, { size: 10, color: GREY });
  const right = { width: RIGHT - LEFT, align: 'right' };
  doc.font('bold').fontSize(18).fillColor(INK).text('Receipt', LEFT, 54, right);
  doc.font('regular').fontSize(10).text(r.number, right).fillColor(GREY).text(r.date, right);
  rule(118, '#cbd5e1');

  write('Received from', LEFT, 136, { size: 11, font: 'bold' });
  for (const line of r.from) write(line, LEFT, doc.y);
  if (r.contact) write(r.contact, LEFT, doc.y, { color: GREY });

  let y = doc.y + 22;
  for (const { label, value, small, font } of r.rows) {
    write(label, LEFT, y, { color: GREY });
    write(value, VALUES, y, { font });
    if (small) write(small, VALUES, doc.y, { size: 9, color: GREY });
    rule(doc.y + 8, '#e2e8f0');
    y = doc.y + 17;
  }
  write('This receipt was made by Abacus Online. Keep it for your records.', LEFT, y + 24, {
    size: 9,
    color: GREY,
  });
  doc.end();
  return Buffer.concat(await doc.toArray());
}
