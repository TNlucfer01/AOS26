// AOS26: every API route, mounted on /api by app.js.
//
// Four route groups from M00, one per role, so a permission mistake is easy
// to spot. Each module adds its routes to the right group:
//   /api/public   Razorpay webhook and the reminder timer (no login). There is no public
//                 sign-up: the owner adds academies (M04).
//   /api/owner    Markitech owner (website)                       M01, M03-M10
//   /api/academy  Academy app (login on /api/academy/auth, app ticket #3)
//   /api/student  Student app (login on /api/student/auth, student app #3)

import { Router } from 'express';
import { requireAcademy, requireRole } from '../middlewares/auth.js';
import { healthRouter } from './health.routes.js';
import { ownerAuthRouter } from './auth.routes.js';
import { academyAuthRouter } from './academyAuth.routes.js';
import { academyProfileRouter } from './academyProfile.routes.js';
import { academyHomeRouter } from './academyHome.routes.js';
import { academyStudentsRouter } from './academyStudents.routes.js';
import { academyPaymentsRouter } from './academyPayments.routes.js';
import { academyAssessmentsRouter } from './academyAssessments.routes.js';
import { academyPromoteRouter } from './academyPromote.routes.js';
import { academyPlanRouter } from './academyPlan.routes.js';
import { studentAuthRouter } from './studentAuth.routes.js';
import { packagesRouter } from './packages.routes.js';
import { academiesRouter } from './academies.routes.js';
import { paymentsRouter } from './payments.routes.js';
import { studentsRouter } from './students.routes.js';
import { studentAppRouter } from './studentApp.routes.js';
import { studentMessagesRouter } from './studentMessages.routes.js';
import { studentPhoneRouter } from './studentPhone.routes.js';
import { studentTestsRouter } from './studentTests.routes.js';
import { overviewRouter, questionsRouter } from './questions.routes.js';
import { razorpayCallback, razorpayWebhook } from '../controllers/plan.controller.js';
import { settingsRouter } from './settings.routes.js';
import { runRemindersFromCron } from '../controllers/settings.controller.js';
import {
  academyCompetitionsRouter,
  ownerCompetitionsRouter,
  studentCompetitionsRouter,
} from './competitions.routes.js';
import { onlyWhatIsOpen, requireAccess } from '../middlewares/studentAccess.js';
import { runCompetitionsFromCron } from '../controllers/competition.controller.js';

export const publicRouter = Router();
// Razorpay calls this when a payment link is paid. Trusted only through
// its signature (RAZORPAY_WEBHOOK_SECRET), never through a login.
publicRouter.post('/razorpay/webhook', razorpayWebhook);
// Razorpay redirects the browser here after a Payment Link is paid.
publicRouter.get('/razorpay/callback', razorpayCallback);
// An outside timer runs the reminder check. Trusted only through CRON_SECRET.
publicRouter.post('/reminders/run', runRemindersFromCron);
// Competition clock cron endpoint (#14). Trusted only through CRON_SECRET.
publicRouter.post('/competitions/run', runCompetitionsFromCron);

export const ownerRouter = Router();
ownerRouter.use(requireRole('owner'));
ownerRouter.use(academiesRouter); // M04: /academies
ownerRouter.use(packagesRouter); // M05: /packages, /addons
ownerRouter.use(paymentsRouter); // M06: /payments
ownerRouter.use(studentsRouter); // M07: /students
ownerRouter.use(questionsRouter); // M08: /questions
ownerRouter.use(overviewRouter); // M03: /dashboard, and /assessments for every academy
ownerRouter.use(settingsRouter); // S-20 /account, S-21 /settings, M07 messages
ownerRouter.use(ownerCompetitionsRouter); // M10: /competitions

export const academyRouter = Router();
academyRouter.use(requireRole('academy'), requireAcademy);
academyRouter.use(academyProfileRouter); // app #5: /profile
academyRouter.use(academyHomeRouter); // app #6: /home
academyRouter.use(academyStudentsRouter); // app #8: /students
academyRouter.use(academyPaymentsRouter); // app #15: /payments/:id
academyRouter.use(academyAssessmentsRouter); // app #16: /assessments
academyRouter.use(academyPromoteRouter); // app #21: /promote
academyRouter.use(academyPlanRouter); // app #22 to #24: /plan
academyRouter.use(academyCompetitionsRouter);

export const studentRouter = Router();
studentRouter.use(requireRole('student'), requireAccess);
// Before onlyWhatIsOpen: a limited login must still take the phone's alerts
// over from a brother or sister.
studentRouter.use(studentPhoneRouter); // student app #20: /phone
studentRouter.use(onlyWhatIsOpen);
studentRouter.use(studentTestsRouter); // student app #6: /tests
studentRouter.use(studentAppRouter); // student app #15: /app-version
studentRouter.use(studentMessagesRouter); // student app #18: /messages
studentRouter.use(studentCompetitionsRouter);

export const apiRouter = Router();
apiRouter.use('/health', healthRouter);
apiRouter.use('/public', publicRouter);
// Login routes first: they must work without a login.
apiRouter.use('/owner/auth', ownerAuthRouter);
apiRouter.use('/owner', ownerRouter);
apiRouter.use('/academy/auth', academyAuthRouter);
apiRouter.use('/academy', academyRouter);
apiRouter.use('/student/auth', studentAuthRouter);
apiRouter.use('/student', studentRouter);
