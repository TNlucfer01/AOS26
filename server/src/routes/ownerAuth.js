// AOS26: M01 owner login, logout, "who am I" and password reset.
//
//   POST /api/owner/auth/login            { email, password }  -> sets the login cookie
//   POST /api/owner/auth/logout           clears the login cookie
//   GET  /api/owner/auth/me               the logged-in owner, or 401
//   POST /api/owner/auth/forgot-password  { email }  -> emails a reset link
//   POST /api/owner/auth/reset-password   { token, password }
//
// These sit OUTSIDE the owner role check (groups.js), because you can't need
// a login to log in. Only /me checks the login, route by route.

import { Router } from 'express';
import jwt from 'jsonwebtoken';
import { config } from '../config.js';
import { AppError } from '../lib/errors.js';
import { requireRole, signToken, SESSION_COOKIE } from '../middleware/requireRole.js';
import { ownerStore } from '../auth/ownerStore.js';
import { checkPassword, hashPassword, assertGoodNewPassword } from '../auth/passwords.js';
import { mailer } from '../mail/mailer.js';

export const ownerAuthRouter = Router();

const SESSION_HOURS = 12;
const RESET_MINUTES = 15;

// The login cookie. httpOnly: page scripts can't read it. secure: only sent
// over https in production. sameSite "lax": not sent when another site
// posts to us, which blocks most cross-site request tricks.
const cookieOptions = {
  httpOnly: true,
  secure: config.isProduction,
  sameSite: 'lax',
  path: '/',
};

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

// What the website is allowed to know about the owner. Never the hash.
function publicOwner(owner) {
  return { id: owner.id, name: owner.name, email: owner.email, lastLoginAt: owner.last_login_at ?? null };
}

ownerAuthRouter.post('/login', async (req, res) => {
  const email = text(req.body?.email, 'email', 'email');
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  if (!password) throw new AppError(400, 'REQUIRED', 'Enter your password.', 'password');

  const owner = await ownerStore.findByEmail(email);

  // Locked: refuse without even checking the password.
  if (owner?.locked_until && owner.locked_until > new Date()) throw lockedError(owner.locked_until);

  // checkPassword takes the same time for an unknown email (see passwords.js).
  if (!(await checkPassword(password, owner?.password_hash))) {
    if (owner) {
      const until = await ownerStore.recordWrongPassword(owner.id);
      if (until) throw lockedError(until);
    }
    // Same words for a wrong email and a wrong password, so nobody can find
    // out which emails exist.
    throw new AppError(401, 'WRONG_LOGIN', 'Wrong email or password.');
  }

  await ownerStore.recordLogin(owner.id);
  const token = signToken({ sub: owner.id, role: 'owner' }, `${SESSION_HOURS}h`);
  res.cookie(SESSION_COOKIE, token, { ...cookieOptions, maxAge: SESSION_HOURS * 60 * 60 * 1000 });
  res.json({ owner: publicOwner({ ...owner, last_login_at: new Date() }) });
});

ownerAuthRouter.post('/logout', (req, res) => {
  res.clearCookie(SESSION_COOKIE, cookieOptions);
  res.json({ ok: true });
});

// The website calls this on every load or refresh: 200 = still logged in.
ownerAuthRouter.get('/me', requireRole('owner'), async (req, res) => {
  const owner = await ownerStore.findById(req.user.id);
  if (!owner) throw new AppError(401, 'SESSION_EXPIRED', 'Your session has ended. Please log in again.');
  res.json({ owner: publicOwner(owner) });
});

// ---- Password reset ------------------------------------------------------
//
// No token table. The reset link holds a short JWT signed with
// JWT_SECRET + the owner's current password hash. When the password
// changes, the hash changes, so the link stops working: it can only be
// used once, and an old link dies as soon as a new password is set.

const RESET_PURPOSE = 'owner_password_reset';

function resetSecret(owner) {
  return `${config.jwtSecret}.${owner.password_hash}`;
}

ownerAuthRouter.post('/forgot-password', async (req, res) => {
  const email = text(req.body?.email, 'email', 'email');
  const owner = await ownerStore.findByEmail(email);

  if (owner) {
    const token = jwt.sign({ sub: owner.id, purpose: RESET_PURPOSE }, resetSecret(owner), {
      expiresIn: `${RESET_MINUTES}m`,
    });
    const link = `${config.appUrl}/reset-password?token=${encodeURIComponent(token)}`;
    await mailer.send({
      to: owner.email,
      subject: 'Reset your Abacus Online password',
      text:
        `Hi ${owner.name},\n\nUse this link to set a new password. ` +
        `It works once and only for ${RESET_MINUTES} minutes:\n\n${link}\n\n` +
        `If you didn't ask for this, you can ignore this email.`,
    });
  }

  // Same answer either way, so nobody can find out which emails exist.
  res.json({ ok: true });
});

ownerAuthRouter.post('/reset-password', async (req, res) => {
  const token = typeof req.body?.token === 'string' ? req.body.token : '';
  const password = req.body?.password;
  const expired = new AppError(400, 'RESET_LINK_EXPIRED', 'This link has expired. Ask for a new one.');

  // Read who the link is for (not trusted yet), then check it properly with
  // that owner's own secret.
  const claimed = jwt.decode(token);
  if (!claimed?.sub || claimed.purpose !== RESET_PURPOSE) throw expired;
  const owner = await ownerStore.findById(claimed.sub);
  if (!owner) throw expired;
  try {
    jwt.verify(token, resetSecret(owner));
  } catch {
    throw expired;
  }

  assertGoodNewPassword(password);
  await ownerStore.setPassword(owner.id, await hashPassword(password));

  // Every old login is now refused (password_changed_at), so clear this
  // browser's cookie too and send the owner to the login page.
  res.clearCookie(SESSION_COOKIE, cookieOptions);
  res.json({ ok: true });
});
