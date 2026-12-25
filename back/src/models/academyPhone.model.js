// AOS26: which phones get an academy's Phone alerts (Academy app #184).
// academy_phones holds each phone's Firebase Cloud Messaging token, kept with
// the Academy login; the Academy app registers them.

import { query } from '../config/db.js';

/**
 * True for a phone `p` that can still open the app of its academy `a`: a new
 * password logs out every other phone, so a phone counts again once it registers
 * after it; a paused login logs out all of them (session.service.js).
 */
const LOGGED_IN_SQL =
  'p.academy_id = a.id AND p.updated_at >= a.password_changed_at AND a.login_paused_at IS NULL';

/** True when academy `a` has a phone that gets its alerts. */
export const hasPhoneSql = `EXISTS (SELECT 1 FROM academy_phones p WHERE ${LOGGED_IN_SQL})`;

export const academyPhoneStore = {
  /** The tokens of every phone that gets this academy's alerts. */
  async tokens(academyId) {
    const { rows } = await query(
      `SELECT p.token FROM academy_phones p JOIN academies a ON ${LOGGED_IN_SQL}
        WHERE a.id = $1 ORDER BY p.id`,
      [academyId],
    );
    return rows.map((r) => r.token);
  },

  /** This phone gets the academy's alerts now, and no other academy's. */
  async register(academyId, token) {
    await query(
      `INSERT INTO academy_phones (academy_id, token) VALUES ($1, $2)
       ON CONFLICT (token) DO UPDATE SET academy_id = EXCLUDED.academy_id, updated_at = now()`,
      [academyId, token],
    );
  },

  /** Forgets phones that no longer exist. */
  async forget(tokens) {
    await query('DELETE FROM academy_phones WHERE token = ANY($1)', [tokens]);
  },
};
