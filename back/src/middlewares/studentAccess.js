// AOS26: asks what the Student login may do now, on every student request
// (student app #13). The rules are in services/student.access.js.

import { studentLoginStore } from '../models/studentLogin.model.js';
import { assertAccess, studentAccess } from '../services/student.access.js';
import { AppError } from '../utils/httpError.js';
import { studentOf } from './auth.js';

/** Runs after requireRole('student') on every student request. */
export async function requireAccess(req, res, next) {
  const facts = await studentLoginStore.accessFacts(studentOf(req), new Date());
  if (!facts) throw new AppError(401, 'SESSION_EXPIRED', 'Your session has ended. Please log in again.');
  req.user.onlyTests = assertAccess(studentAccess(facts, facts.inside)).onlyTests;
  next();
}

/**
 * Runs after requireAccess on the student route group: a student who may only
 * finish a test reaches that test and the list the app opens with. A code of
 * its own, because the app ends the login on LOGIN_PAUSED.
 */
export function onlyOpenTests(req, res, next) {
  const { onlyTests } = req.user;
  const open =
    onlyTests === null ||
    req.path === '/tests' ||
    onlyTests.some((id) => req.path === `/tests/${id}` || req.path.startsWith(`/tests/${id}/`));
  if (!open) {
    throw new AppError(
      403,
      'ONLY_RUNNING_TEST',
      "Your academy's login is paused. You can only finish the test you started.",
    );
  }
  next();
}
