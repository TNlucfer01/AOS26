// AOS26: every database query the owner login needs, in one place (M01).
//
// Why a separate file: the login rules (lockout, reset) live in the route,
// and the SQL lives here. Tests swap these functions for fake ones, so the
// login tests run without a database (same idea as services/session.service.js).

import { query } from '../config/db.js';
import { clearWrongPasswords, countWrongPassword, replacePassword } from '../services/login.lock.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const ownerStore = {
  /** The owner with this email (any capital letters), or undefined. */
  async findByLogin(email) {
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
      `SELECT id, name, email, phone, password_hash, locked_until, last_login_at FROM owners WHERE id = $1`,
      [id],
    );
    return rows[0];
  },

  /** Count one wrong password (services/login.lock.js). */
  async recordWrongPassword(id) {
    return countWrongPassword('owners', id);
  },

  /** A right password: also notes the time. False if locked or changed meanwhile. */
  async recordLogin(owner) {
    return clearWrongPasswords('owners', owner, 'last_login_at = now()');
  },

  /** Save a new password (reset, My account). Returns the change time. */
  async setPassword(owner, passwordHash) {
    return replacePassword('owners', owner, passwordHash);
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
};
