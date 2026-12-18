// AOS26: Academy app login (app ticket #3, AD-1, AD-4).
//
//   POST /api/academy/auth/login  { email, password } -> { token, academy }
//   GET  /api/academy/auth/me     the logged-in academy, or 401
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

import { AppError } from '../utils/httpError.js';
import { academyOf, signToken } from '../middlewares/auth.js';
import { academyLoginStore } from '../models/academyLogin.model.js';
import { checkPassword } from '../services/password.service.js';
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
