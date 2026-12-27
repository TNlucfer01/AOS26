// AOS26: login and role check, shared by every protected route group (M00).
//
// How it works:
// 1. The login route (controllers/auth.controller.js) signs a token (a JWT) that says who you
//    are and your role, e.g. { sub: "<owner uuid>", role: "owner" }.
// 2. The website keeps it in an httpOnly cookie (JavaScript can't read it,
//    which protects it from stolen-script attacks). The Flutter apps will
//    send it in the "Authorization: Bearer <token>" header instead.
// 3. This middleware checks the token and the role before the route runs.
// 4. It also refuses a token made before the last password change
//    (services/session.service.js), so a password reset logs out every old session.
//
// Multi-tenant rule: academyId and studentId come from the token only,
// never from the request body or URL, so a modified app can't ask for
// another academy's data.

import jwt from 'jsonwebtoken';
import { config } from '../config/env.js';
import { callingSite } from '../utils/callingSite.js';
import { AppError } from '../utils/httpError.js';
import { isSessionCurrent } from '../services/session.service.js';

export const SESSION_COOKIE = 'aos26_session';

function readToken(req) {
  const header = req.get('authorization') || '';
  if (header.startsWith('Bearer ')) return header.slice('Bearer '.length);
  // A browser adds the cookie by itself, whichever page made the call. So a
  // page on a site that isn't ours can't act as the owner with it.
  if (callingSite(req) === 'other') return null;
  return req.cookies?.[SESSION_COOKIE] || null;
}

/**
 * Make a login token. The login route calls this after checking the password.
 * expiresIn = null makes a token with no expiry time (the Academy app, AD-1, and the Student app):
 * it then ends only through the session check below.
 */
export function signToken(payload, expiresIn = '12h') {
  return jwt.sign(payload, config.jwtSecret, expiresIn === null ? {} : { expiresIn });
}

/**
 * Only let a request through if it has a valid token with this role.
 * Usage: router.use(requireRole('owner'))
 */
export function requireRole(role) {
  // async: Express 5 passes any error thrown here to the error handler.
  return async (req, res, next) => {
    const token = readToken(req);
    if (!token) {
      throw new AppError(401, 'NOT_LOGGED_IN', 'Please log in first.');
    }

    let payload;
    try {
      payload = jwt.verify(token, config.jwtSecret);
    } catch {
      throw new AppError(401, 'SESSION_EXPIRED', 'Your session has ended. Please log in again.');
    }

    if (payload.role !== role) {
      throw new AppError(403, 'FORBIDDEN', 'You do not have access to this page.');
    }

    if (!(await isSessionCurrent(payload))) {
      throw new AppError(401, 'SESSION_EXPIRED', 'Your session has ended. Please log in again.');
    }

    // Routes read who is calling from here, never from req.body.
    req.user = {
      id: payload.sub,
      role: payload.role,
      academyId: payload.academyId ?? null, // set only for role "academy" and "student"
      studentId: payload.studentId ?? null, // set only for role "student"
    };
    next();
  };
}

/**
 * The academy a request acts for: the token's academyId, never `sub` (who
 * signed in) and never the body or URL (multi-tenant rule).
 */
export function academyOf(req) {
  const academyId = Number(req.user?.academyId);
  if (!Number.isInteger(academyId) || academyId <= 0) {
    throw new AppError(403, 'FORBIDDEN', 'You do not have access to this page.');
  }
  return academyId;
}

/**
 * Runs after requireRole('academy') on the whole /api/academy group, so a
 * token without an academyId reaches no academy route, even one that forgets
 * to call academyOf.
 */
export function requireAcademy(req, res, next) {
  academyOf(req);
  next();
}

/**
 * The student a request acts for: the token's studentId, never the body or
 * URL, so a modified app can't read another student's data.
 */
export function studentOf(req) {
  const studentId = Number(req.user?.studentId);
  if (!Number.isInteger(studentId) || studentId <= 0) {
    throw new AppError(403, 'FORBIDDEN', 'You do not have access to this page.');
  }
  return studentId;
}
