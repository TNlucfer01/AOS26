// AOS26: Student app login, on /api/student/auth (student app #3).
//
// Mounted BEFORE the student group (routes/index.js), because you can't need
// a login to log in. Only /me checks the login. There is no logout route: the
// app forgets its token on Log out.

import { Router } from 'express';
import { requireRole } from '../middlewares/auth.js';
import { requireAccess } from '../middlewares/studentAccess.js';
import * as studentAuthController from '../controllers/studentAuth.controller.js';

export const studentAuthRouter = Router();

studentAuthRouter.post('/login', studentAuthController.login);
studentAuthRouter.post('/link', studentAuthController.loginByLink);
studentAuthRouter.get('/me', requireRole('student'), requireAccess, studentAuthController.me);
