// AOS26: Academy app Home (app ticket #6, A-05).
//
//   GET /api/academy/home  -> { home: { studentsUsed, studentLimit, creditsLeft,
//                                       planEndsAt, standing, planWarning, expiredMessage, ... } }
//   GET /api/academy/home/activity  -> { activity: { needsYou, lastTest, topStudents,
//                                                    recentAssessments } }  (#7)
//   GET /api/academy/home/today     -> { today: { studentsToCheck, closingToday, examsToday } }  (D-95)
//
// students used counts every student (each holds a seat), the same as the
// website's Academies table. The academy comes from the token (#2).

import { AppError } from '../utils/httpError.js';
import { academyOf } from '../middlewares/auth.js';
import { academyHomeStore } from '../models/academyHome.model.js';
import { academyTodayStore } from '../models/academyToday.model.js';
import { homeActivity, homeSummary } from '../services/academy.home.js';
import { homeToday } from '../services/academy.today.js';
import { ASSESSMENT_STATUS_WORDS } from '../services/words.js';

export async function home(req, res) {
  const row = await academyHomeStore.summaryRow(academyOf(req));
  if (!row) throw new AppError(401, 'SESSION_EXPIRED', 'Your session has ended. Please log in again.');
  res.json({ home: homeSummary(row) });
}

export async function activity(req, res) {
  const id = academyOf(req);
  const [waiting, unpaid, lastTest, top, recent] = await Promise.all([
    academyHomeStore.waitingStudents(id),
    academyHomeStore.unpaidEntries(id),
    academyHomeStore.lastTestByLevel(id),
    academyHomeStore.topStudents(id),
    academyHomeStore.recentAssessments(id),
  ]);
  res.json({ activity: homeActivity({ waiting, unpaid, lastTest, top, recent }, ASSESSMENT_STATUS_WORDS) });
}

/** What needs a look today: students to check on, tests that close and exams (D-95). */
export async function today(req, res) {
  const id = academyOf(req);
  const [tests, closing, exams] = await Promise.all([
    academyTodayStore.latestTests(id),
    academyTodayStore.closingToday(id, req.now),
    academyTodayStore.examsToday(id, req.now),
  ]);
  res.json({ today: homeToday({ tests, closing, exams }) });
}
