// AOS26: an academy's limits, changed by the Owner by hand (academy page, Limits
// and usage tab). The changes themselves are planStore's; whether one can be
// undone is in services/limitUndo.js.
//
//   GET  /api/owner/academies/:id/limits                  the tab (?reason=&from=&to=)
//   POST /api/owner/academies/:id/limits                  D-1 change limits (with a reason)
//   POST /api/owner/academies/:id/limits/:changeId/undo   D-35 undo a change

import { AppError } from '../utils/httpError.js';
import { idParam, isoDate, requiredText, wholeNumber } from '../utils/validate.js';
import { planStore } from '../models/plan.model.js';
import { CREDIT_REASONS, creditHistoryStore } from '../models/creditHistory.model.js';
import { creditReasonWords } from '../services/words.js';
import { assertCan } from '../services/academy.standing.js';
import { creditsSpokenFor } from '../services/credits.js';
import { canUndoOverride } from '../services/limitUndo.js';
import { academyOr404 } from './academyOr404.js';

/**
 * ?reason=&from=&to= on the credit history table (Figma D-35 filters).
 * A reason outside the list, a bad date or from after to is refused.
 */
export function creditFilters(q = {}) {
  const f = {};
  if (q.reason) {
    if (!CREDIT_REASONS.includes(q.reason)) {
      throw new AppError(400, 'INVALID', 'Choose a reason from the list.', 'reason');
    }
    f.reason = q.reason;
  }
  if (q.from) f.from = isoDate(q.from, 'from', { label: 'From' });
  if (q.to) f.to = isoDate(q.to, 'to', { label: 'To' });
  if (f.from && f.to && f.from > f.to) {
    throw new AppError(400, 'INVALID_DATE', "'From' must be on or before 'To'.", 'from');
  }
  return f;
}

export async function getLimits(req, res) {
  const id = idParam(req.params.id, 'academy');
  const academy = await academyOr404(id);
  const filters = creditFilters(req.query);
  const [history, overrides] = await Promise.all([
    creditHistoryStore.listForAcademy(id, filters),
    planStore.listOverrides(id),
  ]);
  const now = {
    overrides,
    studentLimit: Number(academy.student_limit),
    studentsUsed: Number(academy.students_used),
    creditsTotal: Number(academy.credits_total),
    creditsSpokenFor: creditsSpokenFor(academy),
  };
  const undoable = new Set(overrides.filter((o) => canUndoOverride(o, now).ok).map((o) => Number(o.id)));
  res.json({
    creditHistory: history.map((h) => ({
      id: Number(h.id),
      change: h.change,
      reason: h.reason,
      reasonText: creditReasonWords(h),
      note: h.note,
      balanceAfter: h.balance_after,
      createdAt: h.created_at,
      changeId: h.limit_override_id ? Number(h.limit_override_id) : null,
      canUndo: h.limit_override_id ? undoable.has(Number(h.limit_override_id)) : false,
    })),
    changes: overrides.map((o) => ({
      id: Number(o.id),
      field: o.field,
      oldValue: o.old_value,
      newValue: o.new_value,
      reason: o.reason,
      createdAt: o.created_at,
      undoneAt: o.undone_at,
      isUndo: Boolean(o.undoes_override_id),
      canUndo: undoable.has(Number(o.id)),
    })),
  });
}

export async function changeLimits(req, res) {
  const id = idParam(req.params.id, 'academy');
  const academy = await academyOr404(id);
  assertCan(academy, 'changeLimits');
  const b = req.body ?? {};
  const change = {
    reason: requiredText(b.reason, 'reason', { label: 'Reason', max: 300 }),
    ownerId: req.user.id,
  };
  if (b.studentLimit !== undefined) {
    change.studentLimit = wholeNumber(b.studentLimit, 'studentLimit', { label: 'Students' });
    if (change.studentLimit < Number(academy.students_used)) {
      throw new AppError(
        409,
        'STUDENTS_DONT_FIT',
        `${academy.name} already has ${academy.students_used} active students.`,
        'studentLimit',
      );
    }
  }
  if (b.creditsLeft !== undefined)
    change.creditsLeft = wholeNumber(b.creditsLeft, 'creditsLeft', { label: 'Credits left' });
  if (b.planEndsOn !== undefined)
    change.planEndsAt = isoDate(b.planEndsOn, 'planEndsOn', { label: 'End date' });
  const changed = await planStore.changeLimits(id, change);
  if (!changed.length) throw new AppError(400, 'NOTHING_CHANGED', 'Nothing was changed.', 'studentLimit');
  res.json({ changed });
}

export async function undoLimitChange(req, res) {
  const id = idParam(req.params.id, 'academy');
  await academyOr404(id);
  await planStore.undoOverride(id, idParam(req.params.changeId, 'change'), req.user.id);
  res.json({ ok: true });
}
