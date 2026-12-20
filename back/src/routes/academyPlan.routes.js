// AOS26: Academy app Plan and payments (app tickets #22 to #24), on the
// academy group (login needed, routes/index.js).
//
//   GET  /api/academy/plan         (#22)
//   GET  /api/academy/plan/renew   (#23)
//   POST /api/academy/plan/renew   (#23)

import { Router } from 'express';
import * as academyPlanController from '../controllers/academyPlan.controller.js';

export const academyPlanRouter = Router();

academyPlanRouter.get('/plan', academyPlanController.getPlan);
academyPlanRouter.get('/plan/renew', academyPlanController.renewQuote);
academyPlanRouter.post('/plan/renew', academyPlanController.renew);
