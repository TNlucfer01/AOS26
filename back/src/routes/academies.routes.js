// AOS26: M04 academies (owner only; mounted on the owner group).
// What each route does is described in controllers/academy.controller.js.

import { Router } from 'express';
import * as academyController from '../controllers/academy.controller.js';

export const academiesRouter = Router();

academiesRouter.get('/academies', academyController.listAcademies);
academiesRouter.get('/academies/:id', academyController.getAcademy);
academiesRouter.post('/academies', academyController.createAcademy);
academiesRouter.put('/academies/:id', academyController.updateAcademy);
academiesRouter.post('/academies/:id/first-payment', academyController.recordFirstPayment);
// Assessments tab (read only)
academiesRouter.get('/academies/:id/assessments', academyController.listAssessments);
academiesRouter.get('/academies/:id/assessments/:assessmentId', academyController.getAssessment);
