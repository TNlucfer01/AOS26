// AOS26: Student lifecycle (spec #55, ticket #57, D-72).
//
// One place decides approving and deleting a Student, each with a reason the
// website shows as it is. Adding a Student is decided inside studentStore.create,
// which locks the Academy and asks the Academy standing module (D-70) there.
// The SQL stays in the Student model; the rules live here.
//
// Delete guard (ticket #37, D-72): a Student with any assessment attempt or any
// competition registration can't be deleted, so no result is ever lost.
//
// Archive (Academy app #92, AD-21, ADR AOS26-0002): an Archived student can't
// log in and holds no place in the student limit, and keeps every attempt,
// promotion and certificate. For now only an Active student with nothing in
// progress can be archived; #93 handles a running assessment or an unpaid
// registration. Unarchive brings them back as Active, only while the academy
// is under its limit. The academy (app) and the Owner (website) both use these.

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
 * Pure: may this Student be archived?
 * @param {{ name: string, status: string, hasOpenAssessments: boolean, hasOpenRegistrations: boolean }} facts
 * @returns {{ ok: true } | { ok: false, code: string, reason: string }}
 */
export function canArchive({ name, status, hasOpenAssessments, hasOpenRegistrations }) {
  if (status === 'archived') {
    return { ok: false, code: 'ALREADY_ARCHIVED', reason: `${name} is already archived.` };
  }
  if (status !== 'active') {
    return {
      ok: false,
      code: 'NOT_APPROVED',
      reason: `${name} is waiting for approval. Approve them first, or delete them.`,
    };
  }
  if (hasOpenAssessments) {
    return {
      ok: false,
      code: 'STUDENT_IN_PROGRESS',
      reason: `${name} has a test that is still running. You can archive them after it closes.`,
    };
  }
  if (hasOpenRegistrations) {
    return {
      ok: false,
      code: 'STUDENT_IN_PROGRESS',
      reason: `${name} has a competition place. You can archive them after its results are out.`,
    };
  }
  return { ok: true };
}

/**
 * Pure: may this Archived Student come back? Only while the academy has a
 * free place (Archived students hold none).
 * @param {{ status: string, used: number, limit: number }} facts
 * @returns {{ ok: true } | { ok: false, code: string, reason: string }}
 */
export function canUnarchive({ status, used, limit }) {
  if (status !== 'archived') {
    return { ok: false, code: 'NOT_ARCHIVED', reason: 'This student is not archived.' };
  }
  if (used >= limit) {
    return {
      ok: false,
      code: 'STUDENT_LIMIT',
      reason: `You're at ${used} of ${limit} students. Archive someone or buy an add-on first.`,
    };
  }
  return { ok: true };
}

/**
 * Pure: may this Student log in? An Archived student can't (AD-21). The
 * Student app's login and every student request ask this
 * (services/session.service.js).
 */
export function canLogIn({ status }) {
  if (status === 'archived') {
    return {
      ok: false,
      code: 'STUDENT_ARCHIVED',
      reason: 'Your academy has archived this login. Please contact your academy.',
    };
  }
  return { ok: true };
}

/** The archive and unarchive decisions for one Student, for the API to send with the Student. */
export async function archiveDecisions(id) {
  const [archive, unarchive] = await Promise.all([
    studentStore.archiveFacts(id),
    studentStore.unarchiveFacts(id),
  ]);
  return { canArchive: canArchive(archive), canUnarchive: canUnarchive(unarchive) };
}

/** Archives the Student, or refuses (409) with the reason canArchive gives. Returns the student. */
export async function archiveStudent(id) {
  return studentStore.archive(id, canArchive);
}

/** Unarchives the Student, or refuses (409) with the reason canUnarchive gives. Returns the student. */
export async function unarchiveStudent(id) {
  return studentStore.unarchive(id, canUnarchive);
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
