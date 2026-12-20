// AOS26: every database query the Academy app login needs (app ticket #3).
//
// Like models/owner.model.js: the login rules live in the controller
// (controllers/academyAuth.controller.js), the SQL lives here, and tests
// swap these functions for pretend ones.

import { query } from '../config/db.js';
import { LOCK_MINUTES, MAX_WRONG_TRIES } from './owner.model.js';

// What the login needs: the password check, the lock, and the standing
// (academy.standing.js reads status, plan_ends_at and login_paused_at).
const LOGIN_COLUMNS = `id, name, email, login_username, password_hash, status, plan_ends_at,
  login_paused_at, login_paused_reason, locked_until, password_changed_at`;

function positiveId(id) {
  const n = Number(id);
  return Number.isInteger(n) && n > 0 ? n : null;
}

export const academyLoginStore = {
  /** The academy whose login is this email (any capital letters), or undefined. */
  async findByLogin(username) {
    const { rows } = await query(
      `SELECT ${LOGIN_COLUMNS} FROM academies
        WHERE lower(login_username) = lower($1) ORDER BY id LIMIT 1`,
      [username],
    );
    return rows[0];
  },

  /** The academy with this id, or undefined. Used by "who am I". */
  async findById(id) {
    const n = positiveId(id);
    if (!n) return undefined;
    const { rows } = await query(`SELECT ${LOGIN_COLUMNS} FROM academies WHERE id = $1`, [n]);
    return rows[0];
  },

  /**
   * Count one wrong password. On the 5th in a row, lock for 15 minutes and
   * start counting again. One UPDATE, so two quick tries can't both slip past
   * the count. Returns the lock end time, or null if not locked.
   */
  async recordWrongPassword(id) {
    const { rows } = await query(
      `UPDATE academies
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

  /** A good login: clear the wrong-try count. */
  async recordLogin(id) {
    await query(`UPDATE academies SET failed_logins = 0, locked_until = NULL WHERE id = $1`, [id]);
  },

  /**
   * Save a new password (reset #4, change #5). password_changed_at = now()
   * ends every older app session; the wrong-try count starts again.
   * Returns the change time, so change password (#5) can sign a token for
   * the phone that made the change.
   */
  async setPassword(id, passwordHash) {
    const { rows } = await query(
      `UPDATE academies
          SET password_hash = $2, password_changed_at = now(), failed_logins = 0, locked_until = NULL
        WHERE id = $1
        RETURNING password_changed_at`,
      [id, passwordHash],
    );
    return rows[0]?.password_changed_at;
  },

  /** What Profile shows (#5): the academy's own details, read only for now. */
  async findProfile(id) {
    const n = positiveId(id);
    if (!n) return undefined;
    const { rows } = await query(
      `SELECT id, name, owner_name, phone, whatsapp, email, address, login_username
         FROM academies WHERE id = $1`,
      [n],
    );
    return rows[0];
  },

  /**
   * The Markitech WhatsApp number a paused academy can write to (AD-4): the
   * owner's phone from My account. null when it isn't filled in.
   */
  /** The academy's logo as a data URL, or null (Home header, AD-6). */
  async findLogo(id) {
    const n = positiveId(id);
    if (!n) return undefined;
    const { rows } = await query(`SELECT id, logo_url FROM academies WHERE id = $1`, [n]);
    return rows[0];
  },

  async markitechWhatsapp() {
    const { rows } = await query(
      `SELECT phone FROM owners WHERE phone IS NOT NULL AND phone <> '' ORDER BY created_at, id LIMIT 1`,
    );
    return rows[0]?.phone ?? null;
  },

  /**
   * For the session check: when this academy's password last changed, or
   * undefined when its sessions must end now (no such academy, or its login
   * is paused).
   */
  async sessionChangedAt(id) {
    const n = positiveId(id);
    if (!n) return undefined;
    const { rows } = await query(`SELECT password_changed_at, login_paused_at FROM academies WHERE id = $1`, [
      n,
    ]);
    if (!rows[0] || rows[0].login_paused_at) return undefined;
    return rows[0].password_changed_at;
  },
};
