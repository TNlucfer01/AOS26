// AOS26: Academy app Home (app ticket #6, A-05).
//
//   GET /api/academy/home  -> { home: { studentsUsed, studentLimit, creditsLeft,
//                                       planEndsAt, standing, planWarning, expiredMessage, ... } }
//
// students used counts every student (each holds a seat), the same as the
// website's Academies table. The academy comes from the token (#2).

import { AppError } from '../utils/httpError.js';
import { academyOf } from '../middlewares/auth.js';
import { academyHomeStore } from '../models/academyHome.model.js';
import { homeSummary } from '../services/academy.home.js';

export async function home(req, res) {
  const row = await academyHomeStore.summaryRow(academyOf(req));
  if (!row) throw new AppError(401, 'SESSION_EXPIRED', 'Your session has ended. Please log in again.');
  res.json({ home: homeSummary(row) });
}
