// AOS26: Academy app assessments (app ticket #16 onward), on the academy group.
//
//   GET  /api/academy/assessments        drafts, running and closed
//   GET  /api/academy/assessments/new    the New assessment form's facts
//   POST /api/academy/assessments        save as draft
//   GET  /api/academy/assessments/:id
//   PUT  /api/academy/assessments/:id    change a draft
//   POST /api/academy/assessments/:id/send   hold credits, copy questions, message parents (#17)

import { Router } from 'express';
import * as assessments from '../controllers/academyAssessments.controller.js';

export const academyAssessmentsRouter = Router();

academyAssessmentsRouter.get('/assessments', assessments.listAssessments);
academyAssessmentsRouter.get('/assessments/new', assessments.newAssessmentForm);
academyAssessmentsRouter.post('/assessments', assessments.createDraft);
academyAssessmentsRouter.get('/assessments/:id', assessments.getAssessment);
academyAssessmentsRouter.put('/assessments/:id', assessments.updateDraft);
academyAssessmentsRouter.post('/assessments/:id/send', assessments.sendAssessment);
