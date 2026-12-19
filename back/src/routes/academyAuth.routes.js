// AOS26: Academy app login, on /api/academy/auth (app ticket #3).
//
//   POST /api/academy/auth/login  { email, password } -> { token, academy }
//   GET  /api/academy/auth/me     the logged-in academy, or 401
//   POST /api/academy/auth/forgot-password  { email }  -> emails a reset link
//   POST /api/academy/auth/reset-password   { token, password }
//   POST /api/academy/auth/change-password  { currentPassword, newPassword } (logged in)
//
// Mounted BEFORE the academy group (routes/index.js), because you can't need
// a login to log in. Only /me checks the login. There is no logout route: the
// app forgets its token on Log out.

import { Router } from 'express';
import { requireAcademy, requireRole } from '../middlewares/auth.js';
import * as academyAuthController from '../controllers/academyAuth.controller.js';

export const academyAuthRouter = Router();

academyAuthRouter.post('/login', academyAuthController.login);
academyAuthRouter.post('/forgot-password', academyAuthController.forgotPassword);
academyAuthRouter.post('/reset-password', academyAuthController.resetPassword);
academyAuthRouter.get('/me', requireRole('academy'), requireAcademy, academyAuthController.me);
academyAuthRouter.post(
  '/change-password',
  requireRole('academy'),
  requireAcademy,
  academyAuthController.changePassword,
);
