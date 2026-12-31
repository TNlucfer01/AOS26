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
// promotion and certificate. Archiving also takes them out of tests they
// haven't started (the credit comes back) and withdraws their unpaid
// competition entries (#93); it waits only while they hold a paid place whose
// results aren't out. Unarchive brings them back as Active, only while the academy
// is under its limit. The academy (app) and the Owner (website) both use these.

import { makeLogin, sendLogin, studentLoginChannels, studentPassword } from './login.service.js';
import { messageResultOut } from './messageResult.js';
import { studentStore } from '../models/student.model.js';
import { cancelRazorpayLinks } from '../models/payment.model.js';
import { AppError } from '../utils/httpError.js';

/**
 * Pure: may a Student with this history be deleted?
 * @param {{ hasAttempts: boolean, hasRegistrations: boolean }} history
 * @returns {{ ok: true } | { ok: false, code: string, reason: string }}
 */
export function canDelete({ hasAttempts, hasRegistrations }) {
  const reasons = [];
  if (hasAttempts) reasons.push('taken tests');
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
 * @param {{ name: string, status: string, paidCompetition: string | null }} facts
 * @returns {{ ok: true } | { ok: false, code: string, reason: string }}
 */
export function canArchive({ name, status, paidCompetition }) {
  if (status === 'archived') {
    return { ok: false, code: 'ALREADY_ARCHIVED', reason: `${name} is already inactive.` };
  }
  if (status !== 'active') {
    return {
      ok: false,
      code: 'NOT_APPROVED',
      reason: `${name} is waiting for approval. Approve them first, or delete them.`,
    };
  }
  // #93: tests not started and unpaid entries are dropped by the archive
  // itself; a paid place waits for its results, so no paid result is lost.
  if (paidCompetition) {
    return {
      ok: false,
      code: 'STUDENT_IN_PROGRESS',
      reason: `${name} has a paid place in ${paidCompetition}. You can make them inactive after its results are out.`,
    };
  }
  return { ok: true };
}

// The Academy is full: what the Owner reads, and what the Academy reads.
const NO_PLACE_LEFT = {
  owner: (used, limit) =>
    `This academy is at ${used} of ${limit} students. Make someone inactive, raise the limit or change its package first.`,
  academy: (used, limit) =>
    `You're at ${used} of ${limit} students. Make someone inactive or buy extras first.`,
};

/**
 * Pure: may this Archived Student come back? Only while the academy has a
 * free place (Archived students hold none).
 * @param {{ status: string, used: number, limit: number }} facts
 * @param {'owner'|'academy'} audience  who reads the reason
 * @returns {{ ok: true } | { ok: false, code: string, reason: string }}
 */
export function canUnarchive({ status, used, limit }, audience) {
  if (status !== 'archived') {
    return { ok: false, code: 'NOT_ARCHIVED', reason: 'This student is not inactive.' };
  }
  if (used >= limit) {
    return {
      ok: false,
      code: 'STUDENT_LIMIT',
      reason: NO_PLACE_LEFT[audience](used, limit),
    };
  }
  return { ok: true };
}

/** The archive and unarchive decisions for one Student, for the API to send with the Student. */
export async function archiveDecisions(id, audience) {
  const [archive, unarchive] = await Promise.all([
    studentStore.archiveFacts(id),
    studentStore.unarchiveFacts(id),
  ]);
  return { canArchive: canArchive(archive), canUnarchive: canUnarchive(unarchive, audience) };
}

/**
 * Archives the Student, or refuses (409) with the reason canArchive gives
 * (#93). Their tests not yet started and unpaid competition entries go in the
 * same transaction; waiting payment links are cancelled after it.
 * Returns the student.
 */
export async function archiveStudent(id) {
  const { student, linkIds } = await studentStore.archive(id, canArchive);
  if (linkIds?.length) await cancelRazorpayLinks(linkIds);
  return student;
}

/** Unarchives the Student, or refuses (409) with the reason canUnarchive gives. Returns the student. */
export async function unarchiveStudent(id, audience) {
  return studentStore.unarchive(id, (facts) => canUnarchive(facts, audience));
}

/**
 * Makes a new login, sends it, and says what the owner sees once.
 * Returns { username, password, sent: [{ channel, to, status, error, words }] }.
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
    sent: results.map(messageResultOut),
  };
}

/**
 * Pure: may this Student get a new login? Only an active one: a waiting
 * student gets the first login from Approve, and an Archived one can't log in.
 * @param {{ name: string, status: string }} student
 * @returns {{ ok: true } | { ok: false, code: string, reason: string }}
 */
export function canSendLogin({ name, status }) {
  if (status === 'archived') {
    return { ok: false, code: 'STUDENT_ARCHIVED', reason: `${name} is inactive. Make them active first.` };
  }
  if (status !== 'active') {
    return {
      ok: false,
      code: 'NOT_APPROVED',
      reason: `${name} is waiting for approval. Approve them to send the login.`,
    };
  }
  return { ok: true };
}

/** A new password for an active Student (Send login / reset), or a refusal (409) with canSendLogin's reason. */
export async function giveNewLogin(student, channels) {
  const decision = canSendLogin(student);
  if (!decision.ok) throw new AppError(409, decision.code, decision.reason);
  const login = await makeLogin(student.roll_no, studentPassword(student));
  await studentStore.setLogin(Number(student.id), login);
  return sendNewLogin(student, login, channels);
}

/**
 * Approves a waiting Student: the Academy's plan must be running (D-26, D-70).
 * The status and the new login are saved in one transaction, so an approved
 * Student always has a login. The message goes after (D-93); if it fails, the
 * owner sees it as not sent and can use Send login.
 * Returns { student, login }.
 */
export async function approveStudent(id, before) {
  const login = await makeLogin(before.roll_no, studentPassword(before));
  const student = await studentStore.approve(id, login);
  return { student, login: await sendNewLogin(student, login, studentLoginChannels()) };
}

/**
 * Approves several of an Academy's waiting Students, one after the other
 * (#218). One that can't be approved doesn't stop the rest. Few at a time:
 * making each password takes the free server a second or two, and the caller
 * asks again for the next ones, so a phone that goes offline in the middle
 * leaves the rest Waiting approval.
 * `reword` puts a refusal in the caller's words. Returns, in the order asked,
 * { id, student, login } or { id, name, refusal: AppError } for each.
 */
export async function approveStudents(academyId, ids, reword = (err) => err) {
  const results = [];
  for (const id of ids) {
    const before = await studentStore.findById(id);
    if (!before || Number(before.academy_id) !== Number(academyId)) {
      results.push({ id, name: null, refusal: new AppError(404, 'NOT_FOUND', 'No such student.') });
      continue;
    }
    // Asked again after a lost answer: they have their login.
    if (before.status === 'active') {
      const refusal = new AppError(409, 'ALREADY_APPROVED', `${before.name} is already approved.`);
      results.push({ id, name: before.name, refusal });
      continue;
    }
    try {
      results.push({ id, ...(await approveStudent(id, before)) });
    } catch (err) {
      if (!(err instanceof AppError)) throw err;
      results.push({ id, name: before.name, refusal: reword(err) });
    }
  }
  return results;
}

/** Making a login is slow on purpose, so one call approves only a few students. */
export const MAX_APPROVE = 5;

/**
 * What approveStudents gave, as the API sends it; `studentOut` makes the student.
 * The passwords are left out: each is made from the student's details (D-89),
 * and a list of them on one screen is easily photographed.
 */
export const approvalsOut = (results, studentOut) =>
  results.map(({ id, student, login, name, refusal }) =>
    refusal
      ? {
          id,
          ok: false,
          name,
          code: refusal.code,
          message: refusal.message,
          offers: refusal.details?.offers ?? [],
        }
      : { id, ok: true, student: studentOut(student), username: login.username, sent: login.sent },
  );
