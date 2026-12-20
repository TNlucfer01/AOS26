// AOS26: Academy app assessments (app ticket #16 onward), on the academy group.
//
//   GET  /api/academy/assessments        drafts, running and closed
//   GET  /api/academy/assessments/new    the New assessment form's facts
//   POST /api/academy/assessments        save as draft
//   GET  /api/academy/assessments/:id
//   PUT  /api/academy/assessments/:id    change a draft
//   POST /api/academy/assessments/:id/send   hold credits, copy questions, message parents (#17)
//   GET  /api/academy/assessments/:id/results   by level, ranked (#18); each row has attemptId (#82)
//   GET  /api/academy/assessments/:id/hardest-questions/:level/:position  wrong students for one question (#83)
//   POST /api/academy/assessments/:id/remind    message parents of those not taken yet (#18)
//   POST /api/academy/assessments/:id/close     Close early, credits of those not started back (#19)
//   POST /api/academy/assessments/:id/end-time  move the end time while it is running (#19)
//   POST /api/academy/assessments/:id/students  add students until the end, a credit each (#20)
//   DELETE /api/academy/assessments/:id/students/:studentId  one who hasn't started, credit back (#20)
//   GET  /api/academy/attempts/:id   Attempt review: one handed-in attempt question by question (#82)
//     -> { attempt: { id, assessmentId, assessmentName, studentId, studentName, level, levelName,
//                     autoSubmitted, score, outOf, accuracyPercent, timeTakenSeconds, rank, rankWords },
//          byType: [{ type, typeWords, right, total }],
//          questions: [{ position, type, numbers, rightAnswer, answerGiven, result, timeTakenMs }] }
//     result is right / wrong / skipped; answerGiven and timeTakenMs may be null.

import { Router } from 'express';
import * as assessments from '../controllers/academyAssessments.controller.js';

export const academyAssessmentsRouter = Router();

academyAssessmentsRouter.get('/assessments', assessments.listAssessments);
academyAssessmentsRouter.get('/assessments/new', assessments.newAssessmentForm);
academyAssessmentsRouter.post('/assessments', assessments.createDraft);
academyAssessmentsRouter.get('/assessments/:id', assessments.getAssessment);
academyAssessmentsRouter.put('/assessments/:id', assessments.updateDraft);
academyAssessmentsRouter.post('/assessments/:id/send', assessments.sendAssessment);
academyAssessmentsRouter.get('/assessments/:id/results', assessments.assessmentResults);
academyAssessmentsRouter.get(
  '/assessments/:id/hardest-questions/:level/:position',
  assessments.getHardestQuestion,
);
academyAssessmentsRouter.post('/assessments/:id/remind', assessments.remindNotTaken);
academyAssessmentsRouter.post('/assessments/:id/close', assessments.closeAssessment);
academyAssessmentsRouter.post('/assessments/:id/end-time', assessments.moveEndTime);
academyAssessmentsRouter.post('/assessments/:id/students', assessments.addStudents);
academyAssessmentsRouter.delete('/assessments/:id/students/:studentId', assessments.removeStudent);
academyAssessmentsRouter.get('/attempts/:id', assessments.getAttemptReview);
