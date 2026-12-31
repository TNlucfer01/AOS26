// AOS26: M01 owner login (controller), logout, "who am I" and password reset.
//
//   POST /api/owner/auth/login            { email, password }  -> sets the login cookie
//   POST /api/owner/auth/logout           clears the login cookie
//   GET  /api/owner/auth/me               the logged-in owner, or 401
//   POST /api/owner/auth/forgot-password  { email }  -> emails a reset link
//   POST /api/owner/auth/reset-password   { token, password }
//   PUT  /api/owner/account               { name, email, phone }   (My account)
//   POST /api/owner/account/password      { currentPassword, newPassword }
//
// The routes are in routes/auth.routes.js. They sit OUTSIDE the owner role
// check, because you can't need a login to log in. Only /me checks the login.

import { config } from '../config/env.js';
import { callingSite } from '../utils/callingSite.js';
import { AppError } from '../utils/httpError.js';
import { signToken, SESSION_COOKIE } from '../middlewares/auth.js';
import { ownerStore } from '../models/owner.model.js';
import { accountLogin, loginName } from '../services/account.login.js';
import { studentLoginChannels } from '../services/login.service.js';
import { requiredText, email as emailInput, mobileNumber } from '../utils/validate.js';

const SESSION_HOURS = 12;

// The login cookie. httpOnly: page scripts can't read it. secure: only sent
// over https in production. sameSite "lax": not sent when another site
// posts to us, which blocks most cross-site request tricks.
//
// The website's copy on Firebase Hosting calls us from another site, so a "lax"
// cookie would never come back. It gets sameSite "none" with "partitioned": the
// browser then keeps the cookie for that website only, and other sites that
// call us don't send it. Needs Chrome or Edge 114, Firefox 141 or Safari 26.2.
function cookieOptions(req) {
  const fromFirebase = callingSite(req) === 'ours';
  return {
    httpOnly: true,
    secure: config.isProduction || fromFirebase,
    sameSite: fromFirebase ? 'none' : 'lax',
    ...(fromFirebase && { partitioned: true }),
    path: '/',
  };
}

// The login flow itself (lock, wrong passwords, reset, change) is in
// services/account.login.js.
const ownerLogin = accountLogin({
  store: ownerStore,
  words: {
    // Same words for a wrong email and a wrong password.
    wrongLogin: () => new AppError(401, 'WRONG_LOGIN', 'Wrong email or password.'),
  },
  reset: {
    purpose: 'owner_password_reset',
    withoutEmail: "The link is in the server's log on Render.",
    secret: (owner) => `${config.jwtSecret}.${owner.password_hash}`,
    email: (owner, token, minutes) => ({
      to: owner.email,
      subject: 'Reset your Abacus Online password',
      text:
        `Hi ${owner.name},\n\nUse this link to set a new password. ` +
        `It works once and only for ${minutes} minutes:\n\n` +
        `${config.appUrl}/reset-password?token=${token}\n\n` +
        `If you didn't ask for this, you can ignore this email.`,
    }),
  },
});

/** The login cookie for this owner. `iat` only after a password change. */
function setLoginCookie(req, res, ownerId, iat) {
  const token = signToken({ sub: ownerId, role: 'owner', ...(iat && { iat }) }, `${SESSION_HOURS}h`);
  res.cookie(SESSION_COOKIE, token, { ...cookieOptions(req), maxAge: SESSION_HOURS * 60 * 60 * 1000 });
}

// What the website is allowed to know about the owner. Never the hash.
function publicOwner(owner) {
  return {
    id: owner.id,
    name: owner.name,
    email: owner.email,
    phone: owner.phone ?? null,
    lastLoginAt: owner.last_login_at ?? null,
    // Where a login can go now: the Send login boxes start with these ticked (D-93).
    loginChannels: studentLoginChannels(),
  };
}

export async function login(req, res) {
  const owner = await ownerLogin.logIn(loginName(req.body?.email, 'email', 'email'), req.body?.password);
  setLoginCookie(req, res, owner.id);
  res.json({ owner: publicOwner({ ...owner, last_login_at: new Date() }) });
}

export function logout(req, res) {
  res.clearCookie(SESSION_COOKIE, cookieOptions(req));
  res.json({ ok: true });
}

// The website calls this on every load or refresh: 200 = still logged in.
export async function me(req, res) {
  const owner = await ownerStore.findById(req.user.id);
  if (!owner) throw new AppError(401, 'SESSION_EXPIRED', 'Your session has ended. Please log in again.');
  res.json({ owner: publicOwner(owner) });
}

// ---- Password reset ------------------------------------------------------

export async function forgotPassword(req, res) {
  await ownerLogin.sendResetLink(loginName(req.body?.email, 'email', 'email'));
  // Same answer either way, so nobody can find out which emails exist.
  res.json({ ok: true });
}

export async function resetPassword(req, res) {
  await ownerLogin.resetPassword(req.body?.token, req.body?.password);
  // Every old login is now refused (password_changed_at), so clear this
  // browser's cookie too and send the owner to the login page.
  res.clearCookie(SESSION_COOKIE, cookieOptions(req));
  res.json({ ok: true });
}

// ---- My account (S-20) -----------------------------------------------------

export async function updateAccount(req, res) {
  const b = req.body ?? {};
  const details = {
    name: requiredText(b.name, 'name', { label: 'Name', max: 80 }),
    email: emailInput(b.email, 'email'),
    phone: mobileNumber(b.phone, 'phone', { required: false }),
  };
  let owner;
  try {
    owner = await ownerStore.updateDetails(req.user.id, details);
  } catch (err) {
    if (err.code === 'EMAIL_TAKEN') {
      throw new AppError(409, 'EMAIL_TAKEN', 'Another login already uses this email.', 'email');
    }
    throw err;
  }
  if (!owner) throw new AppError(401, 'SESSION_EXPIRED', 'Your session has ended. Please log in again.');
  res.json({ owner: publicOwner(owner) });
}

/**
 * Change the password while logged in. Every other browser is logged out
 * (password_changed_at), and this one gets a fresh cookie so it stays in.
 */
export async function changePassword(req, res) {
  const { currentPassword, newPassword } = req.body ?? {};
  const iat = await ownerLogin.changePassword(req.user.id, currentPassword, newPassword);
  setLoginCookie(req, res, req.user.id, iat);
  res.json({ ok: true });
}
