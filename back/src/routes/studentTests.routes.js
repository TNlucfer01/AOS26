// AOS26: Student app tests, on /api/student/tests (student app #6, #7, #12).

import { Router } from 'express';
import * as studentTests from '../controllers/studentTests.controller.js';
import { assessmentsUpToDate } from '../middlewares/assessmentsUpToDate.js';

export const studentTestsRouter = Router();
studentTestsRouter.use(['/tests', '/month'], assessmentsUpToDate);
studentTestsRouter.get('/tests', studentTests.listTests);
studentTestsRouter.get('/month', studentTests.thisMonth);
studentTestsRouter.get('/tests/:id', studentTests.reviewTest);
studentTestsRouter.post('/tests/:id/start', studentTests.startTest);
studentTestsRouter.put('/tests/:id/answers/:questionId', studentTests.saveAnswer);
studentTestsRouter.post('/tests/:id/answers', studentTests.saveAnswers);
studentTestsRouter.post('/tests/:id/hand-in', studentTests.handInTest);
