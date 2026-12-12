// AOS26: every database query the owner login needs, in one place (M01).
//
// Why a separate file: the login rules (lockout, reset) live in the route,
// and the SQL lives here. Tests swap these functions for fake ones, so the
// login tests run without a database (same idea as services/session.service.js).

import { query } from '../config/db.js';

// After this many wrong passwords in a row, login is paused (D-27).
export const MAX_WRONG_TRIES = 5;
export const LOCK_MINUTES = 15;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const ownerStore = {
  /** The owner with this email (any capital letters), or undefined. */
  async findByEmail(email) {
    const { rows } = await query(
      `SELECT id, name, email, password_hash, locked_until
         FROM owners WHERE lower(email) = lower($1)`,
      [email],
    );
    return rows[0];
  },

  /** The owner with this id, or undefined. Used by "who am I" and reset. */
  async findById(id) {
    if (!UUID.test(id)) return undefined;
    const { rows } = await query(
      `SELECT id, name, email, phone, password_hash, last_login_at FROM owners WHERE id = $1`,
      [id],
    );
    return rows[0];
  },

  /**
   * Count one wrong password. On the 5th in a row, lock for 15 minutes and
   * start counting again. Done in one UPDATE so two quick tries can't both
   * slip past the count. Returns the lock end time, or null if not locked.
   */
  async recordWrongPassword(id) {
    const { rows } = await query(
      `UPDATE owners
          SET failed_logins = CASE WHEN failed_logins + 1 >= $2 THEN 0 ELSE failed_logins + 1 END,
              locked_until  = CASE WHEN failed_logins + 1 >= $2
                                   THEN now() + make_interval(mins => $3) ELSE locked_until END
        WHERE id = $1
        RETURNING locked_until`,
      [id, MAX_WRONG_TRIES, LOCK_MINUTES],
    );
    const until = rows[0]?.locked_until;
    return until && until > new Date() ? until : null;
  },

  /** A good login: clear the wrong-try count and note the time. */
  async recordLogin(id) {
    await query(
      `UPDATE owners SET failed_logins = 0, locked_until = NULL, last_login_at = now() WHERE id = $1`,
      [id],
    );
  },

  /**
   * Save a new password. password_changed_at = now() makes every older
   * login token stop working (see services/session.service.js), and clears any lock.
   */
  async setPassword(id, passwordHash) {
    await query(
      `UPDATE owners
          SET password_hash = $2, password_changed_at = now(), failed_logins = 0, locked_until = NULL
        WHERE id = $1`,
      [id, passwordHash],
    );
  },

  /**
   * My account: save name, email and phone. Returns the owner, or throws
   * EMAIL_TAKEN if another owner login already uses that email.
   */
  async updateDetails(id, d) {
    try {
      const { rows } = await query(
        `UPDATE owners SET name = $2, email = $3, phone = $4 WHERE id = $1
         RETURNING id, name, email, phone, last_login_at`,
        [id, d.name, d.email, d.phone],
      );
      return rows[0];
    } catch (err) {
      if (err.code === '23505') err.code = 'EMAIL_TAKEN'; // unique index on lower(email)
      throw err;
    }
  },

  /**
   * My account: a new password chosen while logged in. Returns the new
   * password_changed_at, so the route can sign a fresh login token for this
   * browser that is not older than it (every other session is logged out).
   */
  async changePassword(id, passwordHash) {
    const { rows } = await query(
      `UPDATE owners SET password_hash = $2, password_changed_at = now(), failed_logins = 0, locked_until = NULL
        WHERE id = $1
        RETURNING password_changed_at`,
      [id, passwordHash],
    );
    return rows[0]?.password_changed_at;
  },
};
