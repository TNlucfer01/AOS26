// AOS26: Academy app Home (app ticket #6), on the academy group (login needed).
//
//   GET /api/academy/home
//   GET /api/academy/home/activity  (#7)
//   GET /api/academy/home/today     (D-95)

import { Router } from 'express';
import * as academyHomeController from '../controllers/academyHome.controller.js';
import { assessmentsUpToDate } from '../middlewares/assessmentsUpToDate.js';

export const academyHomeRouter = Router();

academyHomeRouter.get('/home', academyHomeController.home);
academyHomeRouter.get('/home/activity', academyHomeController.activity);
academyHomeRouter.get('/home/today', assessmentsUpToDate, academyHomeController.today);
