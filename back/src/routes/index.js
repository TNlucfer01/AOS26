// AOS26: every API route, mounted on /api by app.js.
//
// Four route groups from M00, one per role, so a permission mistake is easy
// to spot. Each module adds its routes to the right group:
//   /api/public   Razorpay webhook only (no login). There is no public
//                 sign-up: the owner adds academies (M04).
//   /api/owner    Markitech owner (website)                       M01, M03-M10
//   /api/academy  Academy app (later)
//   /api/student  Student app (later)

import { Router } from 'express';
import { requireRole } from '../middlewares/auth.js';
import { healthRouter } from './health.routes.js';
import { ownerAuthRouter } from './auth.routes.js';
import { packagesRouter } from './packages.routes.js';
import { academiesRouter } from './academies.routes.js';
import { paymentsRouter } from './payments.routes.js';
import { studentsRouter } from './students.routes.js';
import { overviewRouter, questionsRouter } from './questions.routes.js';
import { razorpayWebhook } from '../controllers/plan.controller.js';

export const publicRouter = Router();
// Razorpay calls this when a payment link is paid. Trusted only through
// its signature (RAZORPAY_WEBHOOK_SECRET), never through a login.
publicRouter.post('/razorpay/webhook', razorpayWebhook);

export const ownerRouter = Router();
ownerRouter.use(requireRole('owner'));
ownerRouter.use(academiesRouter); // M04: /academies
ownerRouter.use(packagesRouter); // M05: /packages, /addons
ownerRouter.use(paymentsRouter); // M06: /payments
ownerRouter.use(studentsRouter); // M07: /students
ownerRouter.use(questionsRouter); // M08: /questions
ownerRouter.use(overviewRouter); // M03: /dashboard, and /assessments for every academy

export const academyRouter = Router();
academyRouter.use(requireRole('academy'));

export const studentRouter = Router();
studentRouter.use(requireRole('student'));

export const apiRouter = Router();
apiRouter.use('/health', healthRouter);
apiRouter.use('/public', publicRouter);
// Login routes first: they must work without a login.
apiRouter.use('/owner/auth', ownerAuthRouter);
apiRouter.use('/owner', ownerRouter);
apiRouter.use('/academy', academyRouter);
apiRouter.use('/student', studentRouter);
