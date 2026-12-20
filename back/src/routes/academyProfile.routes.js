// AOS26: Academy app Profile (app ticket #5), on the academy group (login
// needed, routes/index.js).
//
//   GET /api/academy/profile
//   GET /api/academy/profile/logo   (Home header)

import { Router } from 'express';
import * as academyProfileController from '../controllers/academyProfile.controller.js';

export const academyProfileRouter = Router();

academyProfileRouter.get('/profile', academyProfileController.profile);
academyProfileRouter.get('/profile/logo', academyProfileController.logo);
