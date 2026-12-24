// AOS26: can a Limit override be undone? The one rule for the Limits page
// (which shows Undo or not) and for the undo itself (card 14).
// Pure on purpose: the store hands in what it read.

import { AppError } from '../utils/httpError.js';

const no = (code, message) => ({ ok: false, code, message });

/**
 * @param {object} override a limit_overrides row
 * @param {object} now how things stand
 * @param {object[]} now.overrides every override of this academy, in any order
 * @param {number} now.creditsSpokenFor used + held (services/credits.js)
 * @returns {{ ok: true } | { ok: false, code: string, message: string }}
 */
export function canUndoOverride(override, { overrides, creditsSpokenFor }) {
  if (override.undone_at) return no('ALREADY_UNDONE', 'This change was already undone.');
  if (override.undoes_override_id) return no('IS_UNDO', 'This change is itself an undo.');
  const later = overrides.some((o) => o.field === override.field && Number(o.id) > Number(override.id));
  if (later) return no('NOT_LATEST', 'Only the latest change to this limit can be undone.');
  if (override.field === 'plan_ends_at' && !override.old_value) {
    return no('NO_OLD_VALUE', 'There was no end date before this change.');
  }
  if (override.field === 'credits_total' && Number(override.old_value) < creditsSpokenFor) {
    return no('CREDITS_USED', 'Some of these credits are already used, so it can’t be undone.');
  }
  return { ok: true };
}

export function assertCanUndo(override, now) {
  const answer = canUndoOverride(override, now);
  if (!answer.ok) throw new AppError(409, answer.code, answer.message);
}
