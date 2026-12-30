// AOS26: one login flow for the owner, academy and student logins (D-27).
//
// The flow is the same three times: find the login, refuse while locked,
// check the password, count a wrong one, clear the count for a right one.
// The owner and the academy can also reset a forgotten password by email and
// change it while logged in. Each login says only what really differs:
//
//   store      findByLogin, findById, recordWrongPassword, recordLogin and,
//              with a reset, setPassword (models/owner, academyLogin, studentLogin)
//   words      wrongLogin() and locked(until): the refusals in its own words
//   reset      { purpose, secret(account), email(account, token, minutes) },
//              or nothing: a student can't reset, only the academy sends a new login
//
// The caller makes the token or cookie, and adds its own checks (not paid,
// paused, archived) after logIn has returned.

import jwt from 'jsonwebtoken';
import { AppError } from '../utils/httpError.js';
import { isLocked, lockedError } from './login.lock.js';
import { mailer } from './mail.service.js';
import { assertGoodNewPassword, checkPassword, hashPassword } from './password.service.js';

export const RESET_MINUTES = 15;

/** The login name as typed, without spaces around it, or "Enter your email.". */
export function loginName(value, field, label) {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new AppError(400, 'REQUIRED', `Enter your ${label}.`, field);
  }
  return value.trim();
}

const resetExpired = () =>
  new AppError(400, 'RESET_LINK_EXPIRED', 'This link has expired. Ask for a new one.');

const wrongCurrentPassword = () =>
  new AppError(400, 'WRONG_PASSWORD', "That isn't your current password.", 'currentPassword');

export function accountLogin({ store, words, reset }) {
  const locked = words.locked ?? lockedError;

  /** The account, when the password is right and the login isn't locked. */
  async function logIn(username, password) {
    if (typeof password !== 'string' || !password) {
      throw new AppError(400, 'REQUIRED', 'Enter your password.', 'password');
    }
    const account = await store.findByLogin(username);

    // Locked: refuse without even checking the password.
    if (isLocked(account)) throw locked(account.locked_until);

    // checkPassword takes the same time for an unknown login (password.service.js),
    // and the words are the same, so nobody can find out which logins exist.
    if (!(await checkPassword(password, account?.password_hash))) {
      if (account) {
        const until = await store.recordWrongPassword(account.id);
        if (until) throw locked(until);
      }
      throw words.wrongLogin();
    }

    // Checking a password is slow. Guesses sent all at once may have locked the
    // login meanwhile, or a new password may have been set: ask again.
    if (!(await store.recordLogin(account))) {
      const now = await store.findById(account.id);
      throw isLocked(now) ? locked(now.locked_until) : words.wrongLogin();
    }
    return account;
  }

  // No token table for the reset link. It holds a short JWT signed with a
  // secret that includes the account's current password hash. When the password
  // changes the hash changes, so a link works once, an old link stops working
  // as soon as a new password is set, and a link made for one account can't be
  // turned into another's.

  /** Emails a reset link, if this login exists. The caller answers the same either way. */
  async function sendResetLink(username) {
    const account = await store.findByLogin(username);
    // No link for a login that has no password yet.
    if (!account?.password_hash) return;
    const token = jwt.sign({ sub: String(account.id), purpose: reset.purpose }, reset.secret(account), {
      expiresIn: `${RESET_MINUTES}m`,
    });
    await mailer.send(reset.email(account, encodeURIComponent(token), RESET_MINUTES));
  }

  async function resetPassword(token, password) {
    // Read who the link is for (not trusted yet), then check it properly with
    // that account's own secret.
    const claimed = typeof token === 'string' ? jwt.decode(token) : null;
    if (!claimed?.sub || claimed.purpose !== reset.purpose) throw resetExpired();
    const account = await store.findById(claimed.sub);
    if (!account?.password_hash) throw resetExpired();
    try {
      jwt.verify(token, reset.secret(account));
    } catch {
      throw resetExpired();
    }
    assertGoodNewPassword(password);
    if (!(await store.setPassword(account, await hashPassword(password)))) throw resetExpired();
  }

  /**
   * A new password chosen while logged in. Every other session ends
   * (password_changed_at). Returns the `iat` for a fresh token, so this one
   * stays in: the change time itself, which the session check (iat >= change
   * time) lets through.
   */
  async function changePassword(id, currentPassword, newPassword) {
    if (typeof currentPassword !== 'string' || !currentPassword) {
      throw new AppError(400, 'REQUIRED', 'Enter your current password.', 'currentPassword');
    }
    const account = await store.findById(id);
    if (!account) {
      throw new AppError(401, 'SESSION_EXPIRED', 'Your session has ended. Please log in again.');
    }
    if (!(await checkPassword(currentPassword, account.password_hash))) throw wrongCurrentPassword();
    assertGoodNewPassword(newPassword, 'newPassword');
    if (newPassword === currentPassword) {
      throw new AppError(400, 'SAME_PASSWORD', 'Choose a password you are not using now.', 'newPassword');
    }
    const changedAt = await store.setPassword(account, await hashPassword(newPassword));
    if (!changedAt) throw wrongCurrentPassword(); // someone else changed it a moment ago
    return Math.ceil(new Date(changedAt).getTime() / 1000);
  }

  return { logIn, sendResetLink, resetPassword, changePassword };
}
