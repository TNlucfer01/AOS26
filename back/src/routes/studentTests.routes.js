// AOS26: Student app tests, on /api/student/tests (student app #6).

import { Router } from 'express';
import * as studentTests from '../controllers/studentTests.controller.js';
import { tickAssessmentsSafely } from '../services/assessment.clock.js';

// The server can sleep when nobody uses it, and its timer sleeps too. So each
// request first closes and hands in what is due. Route tests may swap this.
export const clock = { tick: tickAssessmentsSafely };

export const studentTestsRouter = Router();
studentTestsRouter.use('/tests', async (req, res, next) => {
  await clock.tick();
  next();
});
studentTestsRouter.get('/tests', studentTests.listTests);
