// AOS26: Academy app Plan and payments (app tickets #22 to #24), on the
// academy group (login needed, routes/index.js).
//
//   GET  /api/academy/plan   (#22)

import { Router } from 'express';
import * as academyPlanController from '../controllers/academyPlan.controller.js';

export const academyPlanRouter = Router();

academyPlanRouter.get('/plan', academyPlanController.getPlan);
