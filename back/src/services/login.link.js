// AOS26: the link in a Student login message that logs a family in with one press
// (D-106). It opens the page where families get the Student app, which hands the key
// to the app; the app trades it for a login (POST /api/student/auth/link).
//
// The key is a short signed note, with no table: it is signed with a secret that
// holds the student's password hash, so a new login ends every older link, and it
// can never be used as a login itself. It is after the # in the address, the part a
// browser never sends, so no server writes it down. The message holds the password
// too, so the link gives away nothing more.

import jwt from 'jsonwebtoken';
import { config } from '../config/env.js';

const PURPOSE = 'student_login_link';
const DAYS = 7;

const secretOf = (passwordHash) => `${config.jwtSecret}.student.${passwordHash}`;

/** The address for the message. */
export function studentLoginLink(studentId, passwordHash) {
  const key = jwt.sign({ sub: String(studentId), purpose: PURPOSE }, secretOf(passwordHash), {
    expiresIn: `${DAYS}d`,
  });
  return { key, url: `${config.appUrl}/student-app#login=${key}` };
}

/**
 * The student a key is for, or null when it isn't one, is too old, or the student
 * has a newer login.
 * @param {unknown} key
 * @param {(id: string) => Promise<{ password_hash?: string } | undefined>} findStudent
 */
export async function studentOfLoginKey(key, findStudent) {
  // Who it says it is for, not trusted yet: that student's own secret checks it.
  const claimed = typeof key === 'string' ? jwt.decode(key) : null;
  if (claimed?.purpose !== PURPOSE || !/^\d{1,15}$/.test(claimed.sub ?? '')) return null;
  const student = await findStudent(claimed.sub);
  if (!student?.password_hash) return null;
  try {
    jwt.verify(key, secretOf(student.password_hash));
    return student;
  } catch {
    return null;
  }
}
