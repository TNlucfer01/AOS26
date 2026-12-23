// AOS26: asks what the Student login may do now, on every student request
// (student app #13, #25). The rules are in services/student.access.js.

import { studentLoginStore } from '../models/studentLogin.model.js';
import { assertAccess, assertMayOpen, studentAccess } from '../services/student.access.js';
import { AppError } from '../utils/httpError.js';
import { studentOf } from './auth.js';

/** Runs after requireRole('student') on every student request. */
export async function requireAccess(req, res, next) {
  const facts = await studentLoginStore.accessFacts(studentOf(req), new Date());
  if (!facts) throw new AppError(401, 'SESSION_EXPIRED', 'Your session has ended. Please log in again.');
  req.user.limitedTo = assertAccess(studentAccess(facts)).limitedTo;
  next();
}

/**
 * Runs after requireAccess on the student route group. The list of tests stays
 * open to a limited login, because the app opens with it, and the list of
 * Competitions too when there is a paid exam today. So does /phone: a login
 * takes the phone's alerts over from a brother or sister.
 */
export function onlyWhatIsOpen(req, res, next) {
  const { limitedTo } = req.user;
  const isList = req.path === '/tests' || (req.path === '/competitions' && limitedTo?.exams.length > 0);
  if (!isList && req.path !== '/phone') {
    // An id written any other way (/tests/%35) is refused: it matches nothing.
    const [, kind, id] = /^\/(tests|competitions)\/(\d+)(?:\/|$)/.exec(req.path) ?? [];
    assertMayOpen(limitedTo, {
      testId: kind === 'tests' ? Number(id) : null,
      competitionId: kind === 'competitions' ? Number(id) : null,
    });
  }
  next();
}
