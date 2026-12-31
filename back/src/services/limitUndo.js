// AOS26: can a Limit override be undone, and what does the undo put back? The
// one rule for the Limits page (which shows Undo or not) and for the undo
// itself (card 14).
//
// An Academy may have bought something after the change, so an undo never just
// writes the old number back. Places and credits: it takes back what the change
// added, and Add-ons bought since stay. The end date, and anything a new plan
// has replaced since: it is refused, because the plan the change was made on is
// gone.
// Pure on purpose: the store hands in what it read.

import { AppError } from '../utils/httpError.js';

const no = (code, message) => ({ ok: false, code, message });

const NEW_PLAN = 'A new plan has started since, so this change can’t be undone. Change the limit instead.';
const NEW_PACKAGE = 'The package changed since, so this change can’t be undone. Change the limit instead.';

/**
 * @param {object} override a limit_overrides row, with what happened after it:
 *   plan_since (a first plan or renewal started) and package_since (or the package changed)
 * @param {object} now how things stand
 * @param {object[]} now.overrides every override of this academy, in any order
 * @param {number} now.studentLimit the student limit now
 * @param {number} now.studentsUsed students who hold a place now
 * @param {number} now.creditsTotal the credits in the plan now
 * @param {number} now.creditsSpokenFor used + held (services/credits.js)
 * @returns {{ ok: true, value: number | string } | { ok: false, code: string, message: string }}
 *   value: what the limit goes back to
 */
export function canUndoOverride(override, now) {
  const { overrides, studentLimit, studentsUsed, creditsTotal, creditsSpokenFor } = now;
  if (override.undone_at) return no('ALREADY_UNDONE', 'This change was already undone.');
  if (override.undoes_override_id) return no('IS_UNDO', 'This change is itself an undo.');
  const later = overrides.some((o) => o.field === override.field && Number(o.id) > Number(override.id));
  if (later) return no('NOT_LATEST', 'Only the latest change to this limit can be undone.');
  if (override.plan_since) return no('PLAN_SINCE', NEW_PLAN);

  const added = Number(override.new_value) - Number(override.old_value);
  if (override.field === 'student_limit') {
    // A Package change sets the limit anew; an Add-on only adds to it.
    if (override.package_since) return no('PACKAGE_SINCE', NEW_PACKAGE);
    const value = Math.max(0, studentLimit - added);
    // The same rule as the Change limits form: never below the students there.
    return value < studentsUsed
      ? no(
          'STUDENTS_DONT_FIT',
          `There are ${studentsUsed} active students now, so it can’t go back to ${value}.`,
        )
      : { ok: true, value };
  }
  if (override.field === 'credits_total') {
    const value = creditsTotal - added;
    return value < creditsSpokenFor
      ? no('CREDITS_USED', 'Some of these credits are already used, so it can’t be undone.')
      : { ok: true, value };
  }
  return override.old_value
    ? { ok: true, value: override.old_value }
    : no('NO_OLD_VALUE', 'There was no end date before this change.');
}

/** What the undo puts back, or the API's 409 when it is refused. */
export function undoneValue(override, now) {
  const answer = canUndoOverride(override, now);
  if (!answer.ok) throw new AppError(409, answer.code, answer.message);
  return answer.value;
}
