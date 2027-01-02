// AOS26: M08 question bank, plus the owner's cross-academy pages
// (Dashboard, all Assessments). Owner only; mounted on the owner group.

import { Router } from 'express';
import * as questionController from '../controllers/question.controller.js';
import * as overviewController from '../controllers/overview.controller.js';
import * as insightController from '../controllers/insight.controller.js';

export const questionsRouter = Router();

questionsRouter.get('/questions/levels', questionController.listLevels);
questionsRouter.get('/questions/to-check', insightController.listQuestionsToCheck);
questionsRouter.get('/questions', questionController.listQuestions);
questionsRouter.post('/questions', questionController.createQuestion);
questionsRouter.put('/questions/:id', questionController.updateQuestion);
questionsRouter.delete('/questions/:id', questionController.deleteQuestion);

export const overviewRouter = Router();
overviewRouter.get('/dashboard', overviewController.getDashboard);
overviewRouter.get('/dashboard/needs-you', overviewController.getNeedsYou);
overviewRouter.get('/dashboard/insights', insightController.getInsights);
overviewRouter.post('/academies/:id/quiet-reminder', insightController.remindQuietAcademy);
overviewRouter.get('/assessments', overviewController.listAllAssessments);
