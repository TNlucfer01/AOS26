// AOS26: Academy app Plan and payments (app tickets #22 to #24).
//
//   GET  /api/academy/plan    the package, end date, students used and limit,
//                             credits with their history, and the payments (#22)
//
// Every read is the signed-in academy's own (academyOf). Prices come from
// the Quote (services/plan.quote.js), the same as on the owner website.

import { AppError } from '../utils/httpError.js';
import { academyOf } from '../middlewares/auth.js';
import { academyPlanViewStore } from '../models/academyPlanView.model.js';
import { homeSummary } from '../services/academy.home.js';
import { REASON_WORDS, describe } from './plan.controller.js';

const PAYMENT_STATUS_WORDS = { pending: 'Waiting for payment', paid: 'Paid', failed: 'Not paid' };

const iso = (v) => (v ? new Date(v).toISOString() : null);

/** A payment as the academy sees it: what it was for, how much, and where it stands. */
export function academyPaymentRow(row) {
  return {
    id: Number(row.id),
    purpose: row.purpose,
    description: describe(row),
    amountPaise: Number(row.amount_paise),
    status: row.status, // pending | paid | failed
    statusWords: PAYMENT_STATUS_WORDS[row.status] ?? row.status,
    createdAt: iso(row.created_at),
    paidAt: iso(row.paid_at),
  };
}

export function creditRow(h) {
  return {
    id: Number(h.id),
    change: Number(h.change),
    reasonText:
      h.reason === 'assessment' && h.assessment_name
        ? `Assessment: ${h.assessment_name}`
        : REASON_WORDS[h.reason],
    balanceAfter: Number(h.balance_after),
    createdAt: iso(h.created_at),
  };
}

export async function getPlan(req, res) {
  const academyId = academyOf(req);
  const [row, pkg, history, payments] = await Promise.all([
    academyPlanViewStore.summaryRow(academyId),
    academyPlanViewStore.currentPackage(academyId),
    academyPlanViewStore.creditHistory(academyId),
    academyPlanViewStore.payments(academyId),
  ]);
  if (!row) throw new AppError(401, 'SESSION_EXPIRED', 'Your session has ended. Please log in again.');
  const summary = homeSummary(row);
  res.json({
    plan: {
      packageId: pkg ? Number(pkg.id) : null,
      packageName: pkg?.name ?? null,
      standing: summary.standing,
      planEndsAt: summary.planEndsAt,
      daysLeft: summary.daysLeft,
      studentsUsed: summary.studentsUsed,
      studentLimit: summary.studentLimit,
      creditsTotal: summary.creditsTotal,
      creditsUsed: Number(row.credits_used ?? 0),
      creditsHeld: Number(row.credits_held ?? 0),
      creditsLeft: summary.creditsLeft,
      planWarning: summary.planWarning,
      expiredMessage: summary.expiredMessage,
    },
    creditHistory: history.map(creditRow),
    payments: payments.map(academyPaymentRow),
  });
}
