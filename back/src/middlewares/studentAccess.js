// AOS26: asks what the Student login may do now, on every student request
// (student app #13). The rules are in services/student.access.js.

import { studentLoginStore } from '../models/studentLogin.model.js';
import { assertAccess, assertMayOpenTest, studentAccess } from '../services/student.access.js';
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
 * Runs after requireAccess on the student route group. The list of tests stays
 * open to a student who may only finish a test: the app opens with it.
 */
export function onlyOpenTests(req, res, next) {
  const testId = Number(/^\/tests\/(\d+)(\/|$)/.exec(req.path)?.[1]);
  if (req.path !== '/tests') assertMayOpenTest(req.user, testId);
  next();
}
