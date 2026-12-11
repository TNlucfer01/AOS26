// AOS26: M01 owner login, on /api/owner/auth.
//
//   POST /api/owner/auth/login            { email, password }  -> sets the login cookie
//   POST /api/owner/auth/logout           clears the login cookie
//   GET  /api/owner/auth/me               the logged-in owner, or 401
//   POST /api/owner/auth/forgot-password  { email }  -> emails a reset link
//   POST /api/owner/auth/reset-password   { token, password }
//
// Mounted BEFORE the owner group (routes/index.js), because you can't need
// a login to log in. Only /me checks the login.

import { Router } from 'express';
import { requireRole } from '../middlewares/auth.js';
import * as authController from '../controllers/auth.controller.js';

export const ownerAuthRouter = Router();

ownerAuthRouter.post('/login', authController.login);
ownerAuthRouter.post('/logout', authController.logout);
ownerAuthRouter.get('/me', requireRole('owner'), authController.me);
ownerAuthRouter.post('/forgot-password', authController.forgotPassword);
ownerAuthRouter.post('/reset-password', authController.resetPassword);
