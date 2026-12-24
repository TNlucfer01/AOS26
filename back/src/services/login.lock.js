// AOS26: the login lock (D-27), one rule for the owner, academy and student
// logins: 5 wrong passwords in a row stop login for 15 minutes.

import { query } from '../config/db.js';
import { AppError } from '../utils/httpError.js';

export const MAX_WRONG_TRIES = 5;
export const LOCK_MINUTES = 15;

/**
 * Count one wrong password. On the 5th in a row, lock for 15 minutes and
 * start counting again. One UPDATE, so two quick tries can't both slip past
 * the count. Returns the lock end time, or null if not locked.
 * `table` is written in our code, never taken from a request.
 */
export async function countWrongPassword(table, id) {
  const { rows } = await query(
    `UPDATE ${table}
        SET failed_logins = CASE WHEN failed_logins + 1 >= $2 THEN 0 ELSE failed_logins + 1 END,
            locked_until  = CASE WHEN failed_logins + 1 >= $2
                                 THEN now() + make_interval(mins => $3) ELSE locked_until END
      WHERE id = $1
      RETURNING locked_until`,
    [id, MAX_WRONG_TRIES, LOCK_MINUTES],
  );
  const until = rows[0]?.locked_until;
  return until && until > new Date() ? until : null;
}

/**
 * A right password: clear the wrong-try count. The lock and the password are
 * checked again in the same UPDATE, because checking a password is slow: false,
 * and nothing changes, if the login was locked or got a new password after
 * `account` was read. `table` and `also` (another column to set) are written in
 * our code, never taken from a request.
 */
export async function clearWrongPasswords(table, account, also = '') {
  const { rowCount } = await query(
    `UPDATE ${table} SET failed_logins = 0, locked_until = NULL ${also && `, ${also}`}
      WHERE id = $1 AND password_hash = $2 AND (locked_until IS NULL OR locked_until <= now())`,
    [account.id, account.password_hash],
  );
  return rowCount > 0;
}

/**
 * Save a new password. password_changed_at = now() ends every older session
 * (services/session.service.js), and the wrong-try count starts again.
 * Returns the change time, or undefined, and nothing changes, if another
 * password was set after `account` was read.
 */
export async function replacePassword(table, account, passwordHash) {
  const { rows } = await query(
    `UPDATE ${table}
        SET password_hash = $2, password_changed_at = now(), failed_logins = 0, locked_until = NULL
      WHERE id = $1 AND password_hash = $3
      RETURNING password_changed_at`,
    [account.id, passwordHash, account.password_hash],
  );
  return rows[0]?.password_changed_at;
}

/** Is this login locked now? `row` is what the login query found, or undefined. */
export function isLocked(row) {
  return Boolean(row?.locked_until && row.locked_until > new Date());
}

/** The refusal while locked. The screens read how long is left from the details. */
export function lockedError(until, message = 'Too many tries. Try again in 15 minutes.') {
  return new AppError(423, 'ACCOUNT_LOCKED', message, null, {
    lockedUntil: until.toISOString(),
    retryAfterSeconds: secondsLeft(until),
  });
}

/** The same refusal in the Student app's words (L-3), with the minutes left. */
export function studentLockedError(until) {
  // Never 16: the database's clock can be a little ahead of ours.
  const minutes = Math.min(LOCK_MINUTES, Math.ceil(secondsLeft(until) / 60));
  return lockedError(
    until,
    `Too many wrong tries. You can try again in ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}.`,
  );
}

function secondsLeft(until) {
  return Math.max(1, Math.ceil((until.getTime() - Date.now()) / 1000));
}
