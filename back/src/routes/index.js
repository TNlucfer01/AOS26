// AOS26: every API route, mounted on /api by app.js.
//
// Four route groups from M00, one per role, so a permission mistake is easy
// to spot. Each module adds its routes to the right group:
//   /api/public   Razorpay webhook, the reminder timer, the import template and receipt downloads (no
//                 login). There is no public sign-up: the owner adds academies (M04).
//   /api/owner    Markitech owner (website)                       M01, M03-M10
//   /api/academy  Academy app (login on /api/academy/auth, app ticket #3)
//   /api/student  Student app (login on /api/student/auth, student app #3)

import { Router } from 'express';
import { assessmentsNotBehind } from '../middlewares/assessmentsUpToDate.js';
import { requireAcademy, requireRole } from '../middlewares/auth.js';
import { healthRouter } from './health.routes.js';
import { ownerAuthRouter } from './auth.routes.js';
import { academyAuthRouter } from './academyAuth.routes.js';
import { academyProfileRouter } from './academyProfile.routes.js';
import { academyHomeRouter } from './academyHome.routes.js';
import { academyStudentsRouter } from './academyStudents.routes.js';
import { academyGroupsRouter } from './academyGroups.routes.js';
import { academyPaymentsRouter } from './academyPayments.routes.js';
import { academyAssessmentsRouter } from './academyAssessments.routes.js';
import { academyPromoteRouter } from './academyPromote.routes.js';
import { academyPlanRouter } from './academyPlan.routes.js';
import { academyPhoneRouter } from './academyPhone.routes.js';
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
import { razorpayAppCallback, razorpayCallback, razorpayWebhook } from '../controllers/payment.controller.js';
import { downloadReceipt } from '../controllers/academyPayments.controller.js';
import { sendImportTemplate } from '../controllers/studentImport.controller.js';
import { settingsRouter } from './settings.routes.js';
import {
  academyCompetitionsRouter,
  ownerCompetitionsRouter,
  studentCompetitionsRouter,
} from './competitions.routes.js';
import { oncePerPress } from '../middlewares/oncePerPress.js';
import { onlyWhatIsOpen, requireAccess } from '../middlewares/studentAccess.js';
import { requireCronSecret, runCompetitions, runReminders } from '../controllers/cron.controller.js';

export const publicRouter = Router();
// Razorpay calls this when a payment link is paid. Trusted only through
// its signature (RAZORPAY_WEBHOOK_SECRET), never through a login.
publicRouter.post('/razorpay/webhook', razorpayWebhook);
// Razorpay redirects the browser here after a Payment Link is paid.
publicRouter.get('/razorpay/callback', razorpayCallback);
publicRouter.get('/razorpay/callback/app', razorpayAppCallback); // paid in the Academy app
// The Student import's Excel template (#217): headings and a made-up example.
publicRouter.get('/student-import-template.xlsx', sendImportTemplate);
// A receipt PDF (D-91). Trusted only through the pass in its address.
publicRouter.get('/receipts/:file', downloadReceipt);
// An outside timer runs these. Trusted only through CRON_SECRET.
publicRouter.post('/reminders/run', requireCronSecret, runReminders);
publicRouter.post('/competitions/run', requireCronSecret, runCompetitions);

export const ownerRouter = Router();
ownerRouter.use(requireRole('owner'), assessmentsNotBehind);
ownerRouter.use(academiesRouter); // M04: /academies
ownerRouter.use(packagesRouter); // M05: /packages, /addons
ownerRouter.use(paymentsRouter); // M06: /payments
ownerRouter.use(studentsRouter); // M07: /students
ownerRouter.use(questionsRouter); // M08: /questions
ownerRouter.use(overviewRouter); // M03: /dashboard, and /assessments for every academy
ownerRouter.use(settingsRouter); // S-20 /account, S-21 /settings, M07 messages
ownerRouter.use(ownerCompetitionsRouter); // M10: /competitions

export const academyRouter = Router();
academyRouter.use(requireRole('academy'), requireAcademy, assessmentsNotBehind, oncePerPress);
academyRouter.use(academyProfileRouter); // app #5: /profile
academyRouter.use(academyHomeRouter); // app #6: /home
academyRouter.use(academyStudentsRouter); // app #8: /students
academyRouter.use(academyGroupsRouter); // D-96: /groups
academyRouter.use(academyPaymentsRouter); // app #15: /payments/:id
academyRouter.use(academyAssessmentsRouter); // app #16: /assessments
academyRouter.use(academyPromoteRouter); // app #21: /promote
academyRouter.use(academyPlanRouter); // app #22 to #24: /plan
academyRouter.use(academyPhoneRouter); // app #186: /phone
academyRouter.use(academyCompetitionsRouter);

export const studentRouter = Router();
studentRouter.use(requireRole('student'), requireAccess, onlyWhatIsOpen);
studentRouter.use(studentTestsRouter); // student app #6: /tests
studentRouter.use(studentAppRouter); // student app #15: /app-version
studentRouter.use(studentMessagesRouter); // student app #18: /messages
studentRouter.use(studentPhoneRouter); // student app #20: /phone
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
