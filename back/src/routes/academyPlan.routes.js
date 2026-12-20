// AOS26: Academy app Plan and payments (app tickets #22 to #24), on the
// academy group (login needed, routes/index.js).
//
//   GET  /api/academy/plan         (#22)
//   GET  /api/academy/plan/renew   (#23)
//   POST /api/academy/plan/renew   (#23)
//   GET  /api/academy/plan/packages        (#24)
//   POST /api/academy/plan/change-package  (#24)
//   GET  /api/academy/plan/addons          (#24)
//   POST /api/academy/plan/addons          (#24)

import { Router } from 'express';
import * as academyPlanController from '../controllers/academyPlan.controller.js';

export const academyPlanRouter = Router();

academyPlanRouter.get('/plan', academyPlanController.getPlan);
academyPlanRouter.get('/plan/renew', academyPlanController.renewQuote);
academyPlanRouter.post('/plan/renew', academyPlanController.renew);
academyPlanRouter.get('/plan/packages', academyPlanController.listChangePackages);
academyPlanRouter.post('/plan/change-package', academyPlanController.changePackageNow);
academyPlanRouter.get('/plan/addons', academyPlanController.listAddons);
academyPlanRouter.post('/plan/addons', academyPlanController.buyAddon);
