// AOS26: Student lifecycle (spec #55, ticket #57, D-72).
//
// One place decides approving and deleting a Student, each with a reason the
// website shows as it is. Adding a Student is decided inside studentStore.create,
// which locks the Academy and asks the Academy standing module (D-70) there.
// The SQL stays in the Student model; the rules live here.
//
// Delete guard (ticket #37, D-72): a Student with any assessment attempt or any
// competition registration can't be deleted, so no result is ever lost.

import { makeLogin, sendLogin } from './login.service.js';
import { studentStore } from '../models/student.model.js';

/**
 * Pure: may a Student with this history be deleted?
 * @param {{ hasAttempts: boolean, hasRegistrations: boolean }} history
 * @returns {{ ok: true } | { ok: false, code: string, reason: string }}
 */
export function canDelete({ hasAttempts, hasRegistrations }) {
  const reasons = [];
  if (hasAttempts) reasons.push('assessment attempts');
  if (hasRegistrations) reasons.push('competition registrations');
  if (reasons.length === 0) return { ok: true };
  return {
    ok: false,
    code: 'STUDENT_HAS_HISTORY',
    reason: `Cannot delete this student because they have ${reasons.join(' and ')}.`,
  };
}

/** The delete decision for one Student, for the API to send with the Student. */
export async function deleteDecision(id) {
  return canDelete(await studentStore.deleteHistory(id));
}

/** Deletes the Student, or refuses (409) with the same reason canDelete gives. */
export async function removeStudent(id) {
  await studentStore.remove(id, canDelete);
}

/**
 * Makes a new login, sends it, and says what the owner sees once.
 * Returns { username, password, sent: [{ channel, to, status, error }] }.
 */
export async function sendNewLogin(student, login, channels) {
  const results = await sendLogin(
    {
      greeting: student.father_name || student.mother_name || student.name,
      label: `${student.name} (${student.academy_name})`,
      email: student.email,
      whatsapp: student.whatsapp ?? student.parent_phone,
      academyId: Number(student.academy_id),
      studentId: Number(student.id),
    },
    login,
    channels,
  );
  return {
    username: login.username,
    password: login.password,
    sent: results.map((r) => ({ channel: r.channel, to: r.to, status: r.status, error: r.error ?? null })),
  };
}

/** A new password for an existing Student (Send login / reset). */
export async function giveNewLogin(student, channels) {
  const login = await makeLogin(student.roll_no);
  await studentStore.setLogin(Number(student.id), login);
  return sendNewLogin(student, login, channels);
}

/**
 * Approves a waiting Student: the Academy's plan must be running (D-26, D-70).
 * The status and the new login are saved in one transaction, so an approved
 * Student always has a login. The email goes after; if it fails, the owner
 * sees it as not sent and can use Send login.
 * Returns { student, login }.
 */
export async function approveStudent(id, before) {
  const login = await makeLogin(before.roll_no);
  const student = await studentStore.approve(id, login);
  return { student, login: await sendNewLogin(student, login, ['email']) };
}
