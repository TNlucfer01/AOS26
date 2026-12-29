// AOS26: what a Student login may do now (student app #13, #25, SD-10, SD-19).
//
// One place joins the rules: an Archived student, one still waiting for
// approval, Login paused, work already started, and a paid exam on its day. The login
// (controllers/studentAuth.controller.js) and every student request
// (middlewares/studentAccess.js) both ask here. A plan that has ended stops
// nothing: tests already sent and paid exams can be taken, and old marks stay.

import { AppError } from '../utils/httpError.js';

/**
 * Pure. `inside` holds the ids of tests the student started and may still
 * finish; the login passes none, because a started test gives no new login.
 * `examsToday` holds the Competitions they have a paid exam in today.
 * @returns {{ ok: true, limitedTo: { tests: number[], exams: number[] } | null }
 *         | { ok: false, code: string, reason: string }}
 *   limitedTo: they may open these and nothing else; null = everything.
 */
export function studentAccess({ status, login_paused_at: paused, inside = [], examsToday = [] }) {
  if (status === 'archived') {
    return {
      ok: false,
      code: 'STUDENT_ARCHIVED',
      reason: 'Your academy has closed this login. Please contact your academy.',
    };
  }
  if (status !== 'active') {
    return {
      ok: false,
      code: 'NOT_APPROVED',
      reason: 'Your academy has not approved this login yet. Please contact your academy.',
    };
  }
  if (!paused) return { ok: true, limitedTo: null };
  if (inside.length || examsToday.length)
    return { ok: true, limitedTo: { tests: inside, exams: examsToday } };
  return {
    ok: false,
    code: 'LOGIN_PAUSED',
    reason: "Your academy's login is stopped for now. Please contact your academy.",
  };
}

/** Throws the refusal, if it is one. */
export function assertAccess(access) {
  if (!access.ok) throw new AppError(403, access.code, access.reason);
  return access;
}

/** Why the rest is shut, in the words the app shows; null when nothing is. */
export function limitedWords(limitedTo) {
  if (limitedTo === null) return null;
  const paused = "Your academy's login is stopped for now.";
  if (!limitedTo.exams.length) return `${paused} You can only finish the test you started.`;
  // Also true before the Slot opens and after the exam is handed in.
  return `${paused} Today you can only take your exam${limitedTo.tests.length ? ' and finish the test you started' : ''}.`;
}

/** Throws if a student with a limited login asks for anything else. */
export function assertMayOpen(limitedTo, { testId, competitionId }) {
  if (limitedTo === null || limitedTo.tests.includes(testId) || limitedTo.exams.includes(competitionId))
    return;
  // Not LOGIN_PAUSED: the app ends the login on that one. The name is from
  // before exams (#13); the app knows this code.
  throw new AppError(403, 'ONLY_RUNNING_TEST', limitedWords(limitedTo));
}
