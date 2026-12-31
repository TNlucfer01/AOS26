// AOS26: Academy app payments (app #15). The app polls one payment after
// the Razorpay link until it is settled (A-17). Each look also asks
// Razorpay, so a payment is settled even if its webhook never came. A paid one
// has a receipt to download (D-91).

import { academyOf } from '../middlewares/auth.js';
import { academyStore } from '../models/academy.model.js';
import { paymentStore } from '../models/payment.model.js';
import { planStore } from '../models/plan.model.js';
import { academyPaymentOut } from '../services/academy.payment.js';
import { waitingPayLink } from '../services/academyPay.service.js';
import { receiptNumber } from '../services/payment.view.js';
import { settleFromRazorpay } from '../services/paymentLink.service.js';
import { readReceiptPass, receiptPath } from '../services/receipt.link.js';
import { receiptPdf } from '../services/receipt.pdf.js';
import { AppError } from '../utils/httpError.js';
import { idParam } from '../utils/validate.js';

/** GET /api/academy/payments/:id: only this academy's own payment. */
export async function getPayment(req, res) {
  const id = idParam(req.params.id, 'payment');
  let row = await paymentStore.findForAcademy(id, academyOf(req));
  if (!row) throw new AppError(404, 'NOT_FOUND', 'No such payment.');
  // Don't wait on the webhook alone: if Razorpay says the link is paid, settle it now.
  if (await settleFromRazorpay(row)) row = await paymentStore.findForAcademy(id, academyOf(req));
  // Still waiting: how to pay it, for an app that was closed meanwhile.
  const payLink =
    row.status === 'pending' && row.razorpay_link_id
      ? waitingPayLink(await planStore.findPayment(id), await academyStore.findById(academyOf(req)))
      : null;
  res.json({ payment: { ...academyPaymentOut(row), payLink } });
}

/** GET /api/academy/payments/:id/receipt: the address where the app gets this payment's receipt. */
export async function getReceipt(req, res) {
  const id = idParam(req.params.id, 'payment');
  const row = await paymentStore.findForAcademy(id, academyOf(req));
  if (!row) throw new AppError(404, 'NOT_FOUND', 'No such payment.');
  const receiptNo = receiptNumber(row);
  if (!receiptNo) {
    throw new AppError(409, 'NO_RECEIPT', "This payment isn't paid, so it has no receipt.");
  }
  res.json({ receiptNo, path: receiptPath(row) });
}

const LINK_ENDED = 'This link has ended. Go back to the Abacus Online app and tap Download receipt again.';

/**
 * GET /api/public/receipts/:file?pass=...: the PDF itself, with no login.
 * The pass says which receipt; the file name is only for people. A browser can
 * open the address too, so what goes wrong is said in plain text.
 */
export async function downloadReceipt(req, res) {
  res.set('Cache-Control', 'no-store');
  const pass = readReceiptPass(req.query.pass);
  const detail = pass && (await planStore.findPaymentDetail(pass.paymentId));
  const receiptNo = detail && receiptNumber(detail.payment);
  if (!receiptNo || Number(detail.payment.academy_id) !== pass.academyId) {
    res.status(410).type('text').send(LINK_ENDED);
    return;
  }
  const pdf = await receiptPdf(detail);
  res.attachment(`${receiptNo}.pdf`).send(pdf);
}
