// AOS26: the address the Academy app gets a receipt's PDF from (D-91). It
// needs no login, so a browser can open it too. It carries a signed pass
// instead, for one receipt, that ends after 10 minutes. The pass has no role,
// so it can't be used as a login (middlewares/auth.js); and it is in the query
// string, which the request log never prints.

import jwt from 'jsonwebtoken';
import { config } from '../config/env.js';
import { receiptNumber } from './payment.view.js';

const PURPOSE = 'receipt';

/** "/api/public/receipts/MT-R-000042.pdf?pass=...", for a paid payment. */
export function receiptPath(payment) {
  const pass = jwt.sign(
    { purpose: PURPOSE, paymentId: Number(payment.id), academyId: Number(payment.academy_id) },
    config.jwtSecret,
    { expiresIn: '10m' },
  );
  return `/api/public/receipts/${receiptNumber(payment)}.pdf?pass=${pass}`;
}

/** { paymentId, academyId } of a pass, or null when it isn't one or has ended. */
export function readReceiptPass(pass) {
  try {
    const { purpose, paymentId, academyId } = jwt.verify(pass, config.jwtSecret);
    return purpose === PURPOSE ? { paymentId, academyId } : null;
  } catch {
    return null;
  }
}
