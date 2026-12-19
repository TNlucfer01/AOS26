// AOS26: Academy app login (app ticket #3, AD-1, AD-4).
//
//   POST /api/academy/auth/login  { email, password } -> { token, academy }
//   GET  /api/academy/auth/me     the logged-in academy, or 401
//   POST /api/academy/auth/forgot-password  { email }  -> emails a reset link (#4)
//   POST /api/academy/auth/reset-password   { token, password }
//   POST /api/academy/auth/change-password  { currentPassword, newPassword } -> { token } (#5)
//
// The app keeps the token on the phone and sends it as
// "Authorization: Bearer <token>". It has no expiry time: the academy stays
// logged in until it presses Log out. A new password or a paused login ends
// every older token (services/session.service.js).
//
// The rules match the owner login (controllers/auth.controller.js): the same
// words for a wrong email and a wrong password, and 5 wrong passwords pause
// login for 15 minutes (D-27). On top of that, from the Academy standing:
// * Not paid yet: can't log in (AD-4: it never reaches the app).
// * Login paused: after the right password, the app gets the owner's reason
//   and the Markitech WhatsApp number to show on the login screen.
// * Expired: logs in; the app shows the expired banner (AD-4).

import jwt from 'jsonwebtoken';
import { config } from '../config/env.js';
import { AppError } from '../utils/httpError.js';
import { academyOf, signToken } from '../middlewares/auth.js';
import { academyLoginStore } from '../models/academyLogin.model.js';
import { assertGoodNewPassword, checkPassword, hashPassword } from '../services/password.service.js';
import { mailer } from '../services/mail.service.js';
import { planState, standingOut } from '../services/academy.standing.js';

function text(value, field, label) {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new AppError(400, 'REQUIRED', `Enter your ${label}.`, field);
  }
  return value.trim();
}

function lockedError(until) {
  const seconds = Math.max(1, Math.ceil((until.getTime() - Date.now()) / 1000));
  return new AppError(423, 'ACCOUNT_LOCKED', 'Too many tries. Try again in 15 minutes.', null, {
    lockedUntil: until.toISOString(),
    retryAfterSeconds: seconds,
  });
}

// What the app may know about the academy. Never the hash.
function publicAcademy(row) {
  const { standing, standingWords } = standingOut(row);
  return {
    id: Number(row.id),
    name: row.name,
    email: row.email,
    standing, // active | expired (paused and not paid never log in)
    standingWords,
    planEndsAt: row.plan_ends_at ?? null,
  };
}

export async function login(req, res) {
  const email = text(req.body?.email, 'email', 'email');
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  if (!password) throw new AppError(400, 'REQUIRED', 'Enter your password.', 'password');

  const academy = await academyLoginStore.findByLogin(email);

  // Locked: refuse without even checking the password.
  if (academy?.locked_until && academy.locked_until > new Date()) throw lockedError(academy.locked_until);

  // checkPassword takes the same time for an unknown email.
  if (!(await checkPassword(password, academy?.password_hash))) {
    if (academy) {
      const until = await academyLoginStore.recordWrongPassword(academy.id);
      if (until) throw lockedError(until);
    }
    throw new AppError(401, 'WRONG_LOGIN', 'Wrong email or password.');
  }

  // Only after the right password, so the reason is never shown to a stranger.
  if (planState(academy) === 'pending_payment') {
    throw new AppError(
      403,
      'NOT_PAID',
      "This academy hasn't paid for its first plan yet. Please contact Markitech.",
    );
  }
  if (academy.login_paused_at) {
    throw new AppError(403, 'LOGIN_PAUSED', 'Markitech has paused this login.', null, {
      reason: academy.login_paused_reason ?? null,
      markitechWhatsapp: await academyLoginStore.markitechWhatsapp(),
    });
  }

  await academyLoginStore.recordLogin(academy.id);
  const academyId = Number(academy.id);
  const token = signToken({ sub: String(academyId), role: 'academy', academyId }, null);
  res.json({ token, academy: publicAcademy(academy) });
}

// The app calls this when it opens with a saved token: 200 = still logged in.
export async function me(req, res) {
  const academy = await academyLoginStore.findById(academyOf(req));
  if (!academy) throw new AppError(401, 'SESSION_EXPIRED', 'Your session has ended. Please log in again.');
  res.json({ academy: publicAcademy(academy) });
}

// ---- Forgot password (app ticket #4) ---------------------------------------
//
// The same way as the owner's reset (controllers/auth.controller.js): no
// token table. The link holds a short JWT signed with JWT_SECRET + this
// academy's current password hash. Setting a new password changes the hash,
// so the link works once, and an older link stops working as soon as any new
// password is set. The new password also moves password_changed_at, which
// ends every older app session (services/session.service.js).
//
// The link opens a page on the owner website (front/: /academy/reset-password),
// because a phone opens email links in its browser. After it, the academy
// logs in on the app with the new password.

const RESET_MINUTES = 15;
const RESET_PURPOSE = 'academy_password_reset';

function resetSecret(academy) {
  return `${config.jwtSecret}.academy.${academy.password_hash}`;
}

export async function forgotPassword(req, res) {
  const email = text(req.body?.email, 'email', 'email');
  const academy = await academyLoginStore.findByLogin(email);

  // No link for an academy that can't log in anyway (no password yet).
  if (academy?.password_hash) {
    const token = jwt.sign({ sub: String(academy.id), purpose: RESET_PURPOSE }, resetSecret(academy), {
      expiresIn: `${RESET_MINUTES}m`,
    });
    const link = `${config.appUrl}/academy/reset-password?token=${encodeURIComponent(token)}`;
    await mailer.send({
      // The address the academy logs in with: the one that just matched.
      to: academy.login_username,
      subject: 'Reset your Abacus Online Academy app password',
      text:
        `Hi ${academy.name},\n\nUse this link to set a new password for the Academy app. ` +
        `It works once and only for ${RESET_MINUTES} minutes:\n\n${link}\n\n` +
        `If you didn't ask for this, you can ignore this email.`,
    });
  }

  // Same answer either way, so nobody can find out which emails exist.
  res.json({ ok: true });
}

export async function resetPassword(req, res) {
  const token = typeof req.body?.token === 'string' ? req.body.token : '';
  const password = req.body?.password;
  const expired = new AppError(400, 'RESET_LINK_EXPIRED', 'This link has expired. Ask for a new one.');

  // Read which academy the link claims (not trusted yet), then check it with
  // that academy's own secret. A link made for one academy can't be turned
  // into another's, because the other academy's hash is in its secret.
  const claimed = jwt.decode(token);
  if (!claimed?.sub || claimed.purpose !== RESET_PURPOSE) throw expired;
  const academy = await academyLoginStore.findById(claimed.sub);
  if (!academy?.password_hash) throw expired;
  try {
    jwt.verify(token, resetSecret(academy));
  } catch {
    throw expired;
  }

  assertGoodNewPassword(password);
  await academyLoginStore.setPassword(academy.id, await hashPassword(password));
  res.json({ ok: true });
}

// ---- Change password (app ticket #5) ---------------------------------------

/**
 * Change the password while logged in. Every other phone is logged out
 * (password_changed_at), and this phone gets a fresh token so it stays in.
 */
export async function changePassword(req, res) {
  const current = typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
  if (!current) throw new AppError(400, 'REQUIRED', 'Enter your current password.', 'currentPassword');
  const academyId = academyOf(req);
  const academy = await academyLoginStore.findById(academyId);
  if (!academy) throw new AppError(401, 'SESSION_EXPIRED', 'Your session has ended. Please log in again.');
  if (!(await checkPassword(current, academy.password_hash))) {
    throw new AppError(400, 'WRONG_PASSWORD', "That isn't your current password.", 'currentPassword');
  }
  const next = req.body?.newPassword;
  assertGoodNewPassword(next, 'newPassword');
  if (next === current) {
    throw new AppError(400, 'SAME_PASSWORD', 'Choose a password you are not using now.', 'newPassword');
  }
  const changedAt = await academyLoginStore.setPassword(academyId, await hashPassword(next));
  // The new token's "made at" time (iat) is the change time itself, so the
  // session check (iat >= change time) lets it through. No expiry (AD-1).
  const iat = Math.ceil(new Date(changedAt).getTime() / 1000);
  const token = signToken({ sub: String(academyId), role: 'academy', academyId, iat }, null);
  res.json({ token });
}
