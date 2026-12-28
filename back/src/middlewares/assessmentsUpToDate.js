// AOS26: brings Assessments up to date before a request reads or changes them,
// as routes/competitions.routes.js does for Competitions. The server can sleep
// when nobody uses it, and its timer sleeps too, so each request first closes
// and hands in what is due. req.now is that moment.

import { tickAssessmentsSafely } from '../services/assessment.clock.js';

export async function assessmentsUpToDate(req, res, next) {
  req.now = new Date();
  await tickAssessmentsSafely(req.now);
  next();
}
