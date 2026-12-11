// AOS26: password hashing with bcrypt.
//
// We never store a password, only its bcrypt "hash" (a one-way scramble).
// To check a login we scramble what was typed the same way and compare.

import bcrypt from 'bcryptjs';
import { AppError } from '../utils/httpError.js';

// Cost 12 = how much work each hash takes (about 0.2 s). Slow for an
// attacker trying millions of guesses, still quick for one login.
const COST = 12;

// A real hash of a random password. Used when the email is unknown, so a
// wrong email takes as long as a wrong password and an attacker can't tell
// which emails exist by timing the answer.
const DUMMY_HASH = '$2b$12$xpVRe78TSrhnIY4ICl.IMuGSUoSUsXrBSQwQYRzNgZDoID7ry/5Se';

export function hashPassword(password) {
  return bcrypt.hash(password, COST);
}

/** True if the password matches. Pass hash = undefined for an unknown email. */
export async function checkPassword(password, hash) {
  const ok = await bcrypt.compare(password, hash ?? DUMMY_HASH);
  return Boolean(hash) && ok;
}

/**
 * Rules for a new password. At least 10 characters (same as the seed).
 * At most 72 bytes, because bcrypt ignores anything after that.
 */
export function assertGoodNewPassword(password, field = 'password') {
  if (typeof password !== 'string' || password.length < 10) {
    throw new AppError(400, 'WEAK_PASSWORD', 'Use at least 10 characters.', field);
  }
  if (Buffer.byteLength(password, 'utf8') > 72) {
    throw new AppError(400, 'WEAK_PASSWORD', 'Use 72 characters or fewer.', field);
  }
}
