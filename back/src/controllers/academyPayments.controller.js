// AOS26: Academy app payments (app #15). The app polls one payment after
// the Razorpay link until it is settled (A-17).

import { academyOf } from '../middlewares/auth.js';
import { paymentStore } from '../models/payment.model.js';
import { academyPaymentOut } from '../services/academy.payment.js';
import { AppError } from '../utils/httpError.js';
import { idParam } from '../utils/validate.js';

/** GET /api/academy/payments/:id: only this academy's own payment. */
export async function getPayment(req, res) {
  const id = idParam(req.params.id, 'payment');
  const row = await paymentStore.findForAcademy(id, academyOf(req));
  if (!row) throw new AppError(404, 'NOT_FOUND', 'No such payment.');
  res.json({ payment: academyPaymentOut(row) });
}
