// AOS26: what a Student login may do now (student app #13, SD-10, SD-19).
//
// One place joins the rules: an Archived student, Login paused, and work
// already started. The login (controllers/studentAuth.controller.js) and every
// student request (middlewares/studentAccess.js) both ask here. A plan that has ended
// stops nothing: tests already sent can be taken, and old marks stay.

import { AppError } from '../utils/httpError.js';

/**
 * Pure. `inside` holds the ids of tests the student is in, or left so shortly
 * ago that Late answers can still arrive. The login passes none: a pause stops
 * every new login.
 * @returns {{ ok: true, onlyTests: number[] | null } | { ok: false, code: string, reason: string }}
 *   onlyTests: they may finish these tests and nothing else; null = everything.
 */
export function studentAccess({ status, login_paused_at: paused }, inside = []) {
  if (status === 'archived') {
    return {
      ok: false,
      code: 'STUDENT_ARCHIVED',
      reason: 'Your academy has archived this login. Please contact your academy.',
    };
  }
  if (!paused) return { ok: true, onlyTests: null };
  if (inside.length) return { ok: true, onlyTests: inside };
  return {
    ok: false,
    code: 'LOGIN_PAUSED',
    reason: "Your academy's login is paused. Please contact your academy.",
  };
}

/** Throws the refusal, if it is one. */
export function assertAccess(access) {
  if (!access.ok) throw new AppError(403, access.code, access.reason);
  return access;
}
