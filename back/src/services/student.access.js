// AOS26: what a Student login may do now (student app #13, SD-10, SD-19).
//
// One place joins the rules: an Archived student, Login paused, and work
// already started. The login (controllers/studentAuth.controller.js) and every
// student request (middlewares/studentAccess.js) both ask here. A plan that
// has ended stops nothing: tests already sent can be taken, and old marks stay.
// Not here yet: logging in to sit a paid exam on its day (SD-10, app #25).

import { AppError } from '../utils/httpError.js';

/**
 * Pure. `inside` holds the ids of tests the student started and may still
 * finish. The login passes none: a pause stops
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

/** Throws if a student who may only finish [onlyTests] asks for anything else. */
export function assertMayOpenTest({ onlyTests }, testId) {
  if (onlyTests === null || onlyTests.includes(testId)) return;
  // Not LOGIN_PAUSED: the app ends the login on that one.
  throw new AppError(
    403,
    'ONLY_RUNNING_TEST',
    "Your academy's login is paused. You can only finish the test you started.",
  );
}
