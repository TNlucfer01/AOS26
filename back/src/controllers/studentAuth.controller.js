// AOS26: Student app login (student app #3).
//
//   POST /api/student/auth/login  { rollNumber, password } -> { token, student }
//   POST /api/student/auth/link   { key } -> the same, from the link in the login message (D-106)
//   GET  /api/student/auth/me     the logged-in student, or 401
//
// The student and their parent share this login (D-17), on as many phones as
// they like (SD-11). The token has no expiry time: they stay logged in until
// they press Log out. There is no change or forgot password route: only the
// academy sends a new login (SD-7).
//
// A wrong roll number and a wrong password get the same words, so nobody can
// find out which roll numbers exist. An Archived student, one
// still waiting for approval, or one whose academy is paused (unless they have a paid exam today), is told so only after the right password; a phone that is already
// logged in hears the same (services/student.access.js).

import { AppError } from '../utils/httpError.js';
import { requiredText } from '../utils/validate.js';
import { signToken, studentOf } from '../middlewares/auth.js';
import { studentLoginStore } from '../models/studentLogin.model.js';
import { accountLogin } from '../services/account.login.js';
import { studentOfLoginKey } from '../services/login.link.js';
import { studentLockedError } from '../services/login.lock.js';
import { levelName } from '../services/question.rules.js';
import { assertAccess, studentAccess } from '../services/student.access.js';

// What the app may know about the student. Never the hash.
export function publicStudent(row) {
  return {
    id: Number(row.id),
    name: row.name,
    rollNumber: row.roll_no,
    level: Number(row.level),
    levelName: levelName(Number(row.level)),
    academyName: row.academy_name,
    academyPhone: row.academy_phone,
    // Families reach the academy here from Profile (student app #14).
    academyWhatsapp: row.academy_whatsapp ?? row.academy_phone,
  };
}

function wrongLogin() {
  return new AppError(
    401,
    'WRONG_LOGIN',
    "That roll number and password don't match. Check them and try again.",
  );
}

// No reset: only the academy sends a new login (SD-7).
const studentLogin = accountLogin({
  store: studentLoginStore,
  words: { wrongLogin, locked: studentLockedError },
});

export async function login(req, res) {
  const rollNumber = requiredText(req.body?.rollNumber, 'rollNumber', { label: 'Roll number' });
  res.json(await openLogin(await studentLogin.logIn(rollNumber, req.body?.password)));
}

/** The link in the login message: no typing. A newer login, or a week, ends it. */
export async function loginByLink(req, res) {
  const student = await studentOfLoginKey(req.body?.key, (id) => studentLoginStore.findById(id));
  if (!student) {
    throw new AppError(
      401,
      'LOGIN_LINK_ENDED',
      'This link no longer works. Log in with the roll number and password in your newest login message.',
    );
  }
  res.json(await openLogin(student));
}

/** Their token, when this login may be used now. */
async function openLogin(student) {
  const facts = await studentLoginStore.accessFacts(student.id, new Date());
  if (!facts) throw wrongLogin(); // deleted a moment ago
  assertAccess(studentAccess({ ...facts, inside: [] }));

  const studentId = Number(student.id);
  const academyId = Number(student.academy_id);
  const token = signToken({ sub: String(studentId), role: 'student', academyId, studentId }, null);
  return { token, student: publicStudent(student) };
}

// The app calls this when it opens with a saved token: 200 = still logged in.
export async function me(req, res) {
  const student = await studentLoginStore.findById(studentOf(req));
  if (!student) throw new AppError(401, 'SESSION_EXPIRED', 'Your session has ended. Please log in again.');
  res.json({ student: publicStudent(student) });
}
