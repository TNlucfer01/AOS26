// AOS26: brings Assessments up to date before a request reads or changes them,
// as routes/competitions.routes.js does for Competitions. The server can sleep
// when nobody uses it, and its timer sleeps too, so each request first closes
// and hands in what is due. req.now is that moment.

import { assessmentsBehind, tickAssessmentsSafely } from '../services/assessment.clock.js';

export async function assessmentsUpToDate(req, res, next) {
  req.now = new Date();
  await tickAssessmentsSafely(req.now);
  next();
}

/**
 * For every other page an Owner or an academy reads (Home, the plan, students,
 * results): only when the timer hasn't run for a minute, so a page opened right
 * after the server slept doesn't show old credits or an ended test as running,
 * and all the others cost nothing. When the clock fails the page still opens.
 */
export async function assessmentsNotBehind(req, res, next) {
  if (req.method === 'GET' && assessmentsBehind()) {
    await tickAssessmentsSafely().catch((err) => console.error('Assessment clock error:', err.message));
  }
  next();
}
