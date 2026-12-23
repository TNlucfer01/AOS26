// AOS26: checks that a login token is still allowed, beyond its signature.
//
// A token stays valid for 12 hours once signed. If the owner changes or
// resets the password in that time, the old tokens must stop working (for
// example, a laptop that was left logged in). So for each request we look
// up when the password last changed, and refuse tokens made before that.
//
// One lookup per role: owner, academy (Academy app, ticket #3) and student.
// Tests replace these functions so they run without a database.
//
// Student (Academy app #92, AD-21): an Archived student's token is refused
// with the Student lifecycle's reason ("Your academy has archived this
// login..."), so the family sees why. Sending a new login ends every token
// made before it (Student app #5).
//
// The Academy app's token has no expiry time (AD-1), so for an academy this
// check is the only thing that ends a session: a new password, or the owner
// pausing its login.
import { query } from '../config/db.js';
import { academyLoginStore } from '../models/academyLogin.model.js';
import { AppError } from '../utils/httpError.js';
import { canLogIn } from './student.lifecycle.js';

// A UUID looks like 8-4-4-4-12 hex digits. Checking first means a made-up
// ID gets a clean "log in again" instead of a database error.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const sessionLookups = {
  /** When did this owner's password last change? undefined = no such owner. */
  async owner(id) {
    if (!UUID.test(id)) return undefined;
    const { rows } = await query('SELECT password_changed_at FROM owners WHERE id = $1', [id]);
    return rows[0]?.password_changed_at;
  },

  /**
   * The academy is found by the token's academyId, never its `sub` (the same
   * rule as the academy routes, #2). undefined = log out now.
   */
  async academy(sub, payload) {
    return academyLoginStore.sessionChangedAt(payload?.academyId);
  },

  /**
   * The student is found by the token's studentId (or `sub`). undefined = no
   * such student (log out); an Archived student is refused with the reason.
   */
  async student(sub, payload) {
    const id = Number(payload?.studentId ?? sub);
    if (!Number.isSafeInteger(id) || id <= 0) return undefined;
    const { rows } = await query('SELECT status, password_changed_at FROM students WHERE id = $1', [id]);
    if (!rows[0]) return undefined;
    const decision = canLogIn(rows[0]);
    if (!decision.ok) throw new AppError(403, decision.code, decision.reason);
    return rows[0].password_changed_at;
  },
};

/**
 * True if the token can still be used. `payload.iat` is when the token was
 * made, in whole seconds, so we compare whole seconds too.
 */
export async function isSessionCurrent(payload) {
  const lookup = sessionLookups[payload.role];
  if (!lookup) return true; // no lookup for this role
  const changedAt = await lookup(payload.sub, payload);
  if (!changedAt) return false; // the account was deleted (or, for an academy, paused)
  return payload.iat >= Math.floor(changedAt.getTime() / 1000);
}
