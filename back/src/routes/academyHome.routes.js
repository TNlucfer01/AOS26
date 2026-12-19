// AOS26: Academy app Home (app ticket #6), on the academy group (login needed).
//
//   GET /api/academy/home

import { Router } from 'express';
import * as academyHomeController from '../controllers/academyHome.controller.js';

export const academyHomeRouter = Router();

academyHomeRouter.get('/home', academyHomeController.home);
