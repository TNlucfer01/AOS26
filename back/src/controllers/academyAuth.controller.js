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
// The rules match the owner login (services/account.login.js): the same
// words for a wrong email and a wrong password, and 5 wrong passwords pause
// login for 15 minutes (D-27). On top of that, from the Academy standing:
// * Not paid yet: can't log in (AD-4: it never reaches the app).
// * Login paused: after the right password, the app gets the owner's reason
//   and the Markitech WhatsApp number to show on the login screen.
// * Expired: logs in; the app shows the expired banner (AD-4).

import { config } from '../config/env.js';
import { AppError } from '../utils/httpError.js';
import { academyOf, signToken } from '../middlewares/auth.js';
import { academyLoginStore } from '../models/academyLogin.model.js';
import { accountLogin, loginName } from '../services/account.login.js';
import { planState, standingOut } from '../services/academy.standing.js';

const academyLogin = accountLogin({
  store: academyLoginStore,
  words: { wrongLogin: () => new AppError(401, 'WRONG_LOGIN', 'Wrong email or password.') },
  reset: {
    purpose: 'academy_password_reset',
    withoutEmail: 'Contact Markitech for a new password.',
    secret: (academy) => `${config.jwtSecret}.academy.${academy.password_hash}`,
    // The link opens a page on the owner website (front/: /academy/reset-password),
    // because a phone opens email links in its browser. After it, the academy
    // logs in on the app with the new password.
    email: (academy, token, minutes) => ({
      // The address the academy logs in with: the one that just matched.
      to: academy.login_username,
      subject: 'Reset your Abacus Online Academy app password',
      text:
        `Hi ${academy.name},\n\nUse this link to set a new password for the Academy app. ` +
        `It works once and only for ${minutes} minutes:\n\n` +
        `${config.appUrl}/academy/reset-password?token=${token}\n\n` +
        `If you didn't ask for this, you can ignore this email.`,
    }),
  },
});

/** A token for this academy's phone. No expiry (AD-1). `iat` only after a password change. */
function academyToken(academyId, iat) {
  return signToken({ sub: String(academyId), role: 'academy', academyId, ...(iat && { iat }) }, null);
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
  const academy = await academyLogin.logIn(loginName(req.body?.email, 'email', 'email'), req.body?.password);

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

  res.json({ token: academyToken(Number(academy.id)), academy: publicAcademy(academy) });
}

// The app calls this when it opens with a saved token: 200 = still logged in.
export async function me(req, res) {
  const academy = await academyLoginStore.findById(academyOf(req));
  if (!academy) throw new AppError(401, 'SESSION_EXPIRED', 'Your session has ended. Please log in again.');
  res.json({ academy: publicAcademy(academy) });
}

// ---- Forgot password (app ticket #4) ---------------------------------------

export async function forgotPassword(req, res) {
  await academyLogin.sendResetLink(loginName(req.body?.email, 'email', 'email'));
  // Same answer either way, so nobody can find out which emails exist.
  res.json({ ok: true });
}

export async function resetPassword(req, res) {
  await academyLogin.resetPassword(req.body?.token, req.body?.password);
  res.json({ ok: true });
}

// ---- Change password (app ticket #5) ---------------------------------------

/**
 * Change the password while logged in. Every other phone is logged out
 * (password_changed_at), and this phone gets a fresh token so it stays in.
 */
export async function changePassword(req, res) {
  const academyId = academyOf(req);
  const { currentPassword, newPassword } = req.body ?? {};
  const iat = await academyLogin.changePassword(academyId, currentPassword, newPassword);
  res.json({ token: academyToken(academyId, iat) });
}
