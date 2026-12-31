// AOS26: M04 academies (owner only; mounted on the owner group).
// What each route does is described in controllers/academy.controller.js
// plan.controller.js (renew, change package, add-ons), payment.controller.js and
// limits.controller.js.

import { Router } from 'express';
import * as academyController from '../controllers/academy.controller.js';
import * as limitsController from '../controllers/limits.controller.js';
import * as paymentController from '../controllers/payment.controller.js';
import * as planController from '../controllers/plan.controller.js';
import * as overviewController from '../controllers/overview.controller.js';

export const academiesRouter = Router();

// Fixed paths before "/academies/:id", so "export.csv" isn't read as an id.
academiesRouter.get('/quote', planController.getQuote);
academiesRouter.get('/academies/export.csv', academyController.exportAcademies);
academiesRouter.get('/academies/names', academyController.academyNames);
academiesRouter.get('/academies', academyController.listAcademies);
academiesRouter.get('/academies/:id', academyController.getAcademy);
academiesRouter.post('/academies', academyController.createAcademy);
academiesRouter.put('/academies/:id', academyController.updateAcademy);
academiesRouter.post('/academies/:id/first-payment', academyController.recordFirstPayment);
academiesRouter.post('/academies/:id/first-payment-link', academyController.sendFirstPaymentLink);
// Login: reset / send, pause
academiesRouter.post('/academies/:id/new-login', academyController.newAcademyLogin);
academiesRouter.post('/academies/:id/pause', academyController.pauseAcademy);
academiesRouter.post('/academies/:id/unpause', academyController.unpauseAcademy);
academiesRouter.post('/academies/:id/archive', academyController.archiveAcademy);
academiesRouter.post('/academies/:id/unarchive', academyController.unarchiveAcademy);
academiesRouter.post('/academies/:id/reminder', overviewController.remindAcademy);
// Plan and money
academiesRouter.post('/academies/:id/renew', planController.renew);
academiesRouter.post('/academies/:id/change-package', planController.changePackage);
academiesRouter.post('/academies/:id/addons', planController.buyAddon);
// Tabs
academiesRouter.get('/academies/:id/limits', limitsController.getLimits);
academiesRouter.post('/academies/:id/limits', limitsController.changeLimits);
academiesRouter.post('/academies/:id/limits/:changeId/undo', limitsController.undoLimitChange);
academiesRouter.get('/academies/:id/assessments', academyController.listAssessments);
academiesRouter.get('/academies/:id/assessments/:assessmentId', academyController.getAssessment);
academiesRouter.get(
  '/academies/:id/assessments/:assessmentId/attempts/:attemptId',
  academyController.getAssessmentAttempt,
);
academiesRouter.get('/academies/:id/payments', paymentController.listAcademyPayments);
academiesRouter.get('/academies/:id/students', academyController.listAcademyStudents);
academiesRouter.get('/academies/:id/messages', academyController.listAcademyMessages);
