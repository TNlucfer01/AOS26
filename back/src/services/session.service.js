// AOS26: checks that a login token is still allowed, beyond its signature.
//
// A token stays valid for 12 hours once signed. If the owner changes or
// resets the password in that time, the old tokens must stop working (for
// example, a laptop that was left logged in). So for each request we look
// up when the password last changed, and refuse tokens made before that.
//
// One lookup per role. Only the owner has one now; academy and student get
// theirs the same way when their apps are built. Tests replace these functions so they run without
// a database.
import { query } from '../config/db.js';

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
};

/**
 * True if the token can still be used. `payload.iat` is when the token was
 * made, in whole seconds, so we compare whole seconds too.
 */
export async function isSessionCurrent(payload) {
  const lookup = sessionLookups[payload.role];
  if (!lookup) return true; // no lookup for this role yet (academy, student: later)
  const changedAt = await lookup(payload.sub);
  if (!changedAt) return false; // the account was deleted
  return payload.iat >= Math.floor(changedAt.getTime() / 1000);
}
