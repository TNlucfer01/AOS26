// AOS26: Student app tests, on /api/student/tests (student app #6, #7, #12).

import { Router } from 'express';
import * as studentTests from '../controllers/studentTests.controller.js';
import { tickAssessmentsSafely } from '../services/assessment.clock.js';

export const studentTestsRouter = Router();
// The server can sleep when nobody uses it, and its timer sleeps too. So each
// request first closes and hands in what is due.
studentTestsRouter.use('/tests', async (req, res, next) => {
  await tickAssessmentsSafely();
  next();
});
studentTestsRouter.get('/tests', studentTests.listTests);
studentTestsRouter.get('/tests/:id', studentTests.reviewTest);
studentTestsRouter.post('/tests/:id/start', studentTests.startTest);
studentTestsRouter.put('/tests/:id/answers/:questionId', studentTests.saveAnswer);
studentTestsRouter.post('/tests/:id/answers', studentTests.saveAnswers);
studentTestsRouter.post('/tests/:id/hand-in', studentTests.handInTest);
