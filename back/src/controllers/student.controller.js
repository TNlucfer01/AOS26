// AOS26: M07 students, owner side (Students page and each academy's
// Students tab).
//
//   GET    /api/owner/students?search=&academyId=&level=&page=   the Students table
//   GET    /api/owner/students/export.csv                        the same as CSV
//   POST   /api/owner/students                                   Add student
//   POST   /api/owner/students/import/check  { academyId, file }  what an Excel file would add (D-90); saves nothing
//   POST   /api/owner/students/import        { academyId, file }  -> { added, toFix, skipped }
//   POST   /api/owner/students/approve       { academyId, studentIds }  up to 5 -> { results }
//     the answers are the ones of the Academy app (academyStudents.controller.js), in the website's words
//   GET    /api/owner/students/:id                               S-14 portfolio: student, results, level history, messages
//   PUT    /api/owner/students/:id                               Edit student
//   DELETE /api/owner/students/:id                               Delete (a real delete, 12 Dec)
//   POST   /api/owner/students/:id/new-login                     Reset password / Send login
//
// Levels: 0 = Pre-level, then Level 1 to Level 8 (Figma question bank).
// The student's username is their roll number (AB10001, ...).

import { AppError } from '../utils/httpError.js';
import { idParam, optionalText } from '../utils/validate.js';
import {
  academyParam,
  choiceParam,
  levelParam,
  pageParams,
  pickedIds,
  searchParam,
} from '../utils/listParams.js';
import { academyStore } from '../models/academy.model.js';
import { studentStore } from '../models/student.model.js';
import { notificationStore, messageOut } from '../models/notification.model.js';
import { can } from '../services/academy.standing.js';
import { channelsInput } from '../services/login.service.js';
import { STUDENT_STATUS_WORDS, wordsFor } from '../services/words.js';
import {
  MAX_APPROVE,
  approvalsOut,
  approveStudent as approve,
  approveStudents as approveMany,
  archiveDecisions,
  archiveStudent as archive,
  canSendLogin,
  unarchiveStudent as unarchive,
  deleteDecision,
  giveNewLogin,
  removeStudent,
} from '../services/student.lifecycle.js';
import { sendCsv } from '../utils/csv.js';
import { indiaDay } from '../utils/indiaTime.js';
import { sortParam } from '../utils/sort.js';
import { levelName } from '../services/question.rules.js';
import { levelCorrectionInput, studentEditInput, studentInput } from '../services/student.input.js';
import { checkImport, importCheckOut, importStudents } from '../services/student.import.js';
import { shownPercent } from '../utils/percent.js';

// Kept so older imports still work; the rules live in services/question.rules.js.
export { LEVELS, levelName } from '../services/question.rules.js';

const PAGE_SIZE = 25;

export function studentOut(row) {
  return {
    id: Number(row.id),
    academyId: Number(row.academy_id),
    academyName: row.academy_name,
    name: row.name,
    fatherName: row.father_name,
    motherName: row.mother_name,
    parentPhone: row.parent_phone,
    whatsapp: row.whatsapp,
    email: row.email,
    level: row.level,
    rollNo: row.roll_no,
    username: row.login_username,
    hasLogin: Boolean(row.has_login),
    status: row.status,
    statusWords: wordsFor(STUDENT_STATUS_WORDS, row.status),
    archivedAt: row.archived_at ?? null, // AD-21: when the student was archived
    createdAt: row.created_at,
    // May they get a new login, and if not, why (D-70, D-72).
    canSendLogin: canSendLogin(row),
  };
}

// The statuses the Status filter takes: the same ones the server has words for (D-80).
const STUDENT_STATUSES = Object.keys(STUDENT_STATUS_WORDS);

function filters(q) {
  return {
    search: searchParam(q),
    academyId: academyParam(q),
    level: levelParam(q),
    status: choiceParam(q.status, STUDENT_STATUSES),
    sort: sortParam(q),
  };
}

async function studentOr404(id) {
  const student = await studentStore.findById(id);
  if (!student) throw new AppError(404, 'NOT_FOUND', 'No such student.');
  return student;
}

export async function listStudents(req, res) {
  const { page, pageSize, limit, offset } = pageParams(req.query, PAGE_SIZE);
  const { rows, total } = await studentStore.list({
    ...filters(req.query),
    limit,
    offset,
  });
  res.json({ students: rows.map(studentOut), total, page, pageSize });
}

export async function exportStudents(req, res) {
  const { rows } = await studentStore.list(filters(req.query));
  sendCsv(
    res,
    'aos26-students.csv',
    [
      ['Roll no', (r) => r.roll_no],
      ['Name', (r) => r.name],
      ["Father's name", (r) => r.father_name],
      ["Mother's name", (r) => r.mother_name],
      ['Parent contact', (r) => r.parent_phone],
      ['WhatsApp', (r) => r.whatsapp],
      ['Email', (r) => r.email],
      ['Level', (r) => levelName(r.level)],
      ['Academy', (r) => r.academy_name],
      ['Added', (r) => indiaDay(r.created_at)],
    ],
    rows,
  );
}

export async function getStudent(req, res) {
  const id = idParam(req.params.id, 'student');
  const student = await studentOr404(id);
  const [academy, history, messages, results, counts, canDelete, archiveRules] = await Promise.all([
    academyStore.findById(Number(student.academy_id)),
    studentStore.levelHistory(id),
    notificationStore.listForStudent(id),
    studentStore.results(id),
    studentStore.deleteCounts(id),
    deleteDecision(id),
    archiveDecisions(id, 'owner'),
  ]);
  res.json({
    student: studentOut(student),
    // S-14 portfolio: tests taken, oldest first (for the growth graph).
    results: results.map((r) => ({
      id: Number(r.id),
      assessmentId: Number(r.assessment_id),
      name: r.assessment_name,
      code: r.public_code,
      level: Number(r.level), // the level of the paper they sat (D-83)
      takenAt: r.taken_at,
      score: r.score,
      outOf: Number(r.out_of),
      accuracyPercent: shownPercent(r.accuracy_percent),
      timeTakenSeconds: r.time_taken_seconds,
      autoSubmitted: r.status === 'auto_submitted',
    })),
    // May this academy approve students now, and if not, why (D-70).
    canApprove: can(academy, 'approveStudent'),
    // May this student be deleted, and if not, why (D-72). The dialog shows it as is.
    canDelete,
    // May this student be archived or unarchived, and if not, why (#95, D-72):
    // the same decisions the Academy app gets.
    canArchive: archiveRules.canArchive,
    canUnarchive: archiveRules.canUnarchive,
    // What a delete would remove (the delete dialog says it).
    willDelete: {
      results: counts.results,
      openAssessments: counts.open_assessments,
      competitionEntries: counts.competition_entries,
      levelChanges: counts.level_changes,
    },
    levelHistory: history.map((h) => ({
      id: Number(h.id),
      fromLevel: h.from_level,
      toLevel: h.to_level,
      note: h.note,
      createdAt: h.created_at,
    })),
    messages: messages.map(messageOut),
  });
}

/** The academy picked in a form. */
function pickedAcademy(body) {
  const academyId = body?.academyId;
  if (!Number.isInteger(academyId)) throw new AppError(400, 'REQUIRED', 'Choose an academy.', 'academyId');
  return academyId;
}

export async function createStudent(req, res) {
  const academyId = pickedAcademy(req.body);
  const student = await studentStore.create({ ...studentInput(req.body), academyId });
  // Newly created students start in waiting_approval with no password yet;
  // approving them activates them and generates + emails their login.
  res.status(201).json({ student: studentOut(student) });
}

/** What an Excel file would add to an academy, and which rows need fixing (D-90). Saves nothing. */
export async function checkStudentImport(req, res) {
  res.json(importCheckOut(await checkImport(pickedAcademy(req.body), req.body.file, 'owner')));
}

/** Adds the file's good rows, Waiting approval. */
export async function addStudentImport(req, res) {
  const { added, toFix, skipped } = await importStudents(pickedAcademy(req.body), req.body.file, 'owner');
  res.status(201).json({ added: added.map(studentOut), toFix, skipped });
}

/** Approve and send the login of a few waiting students of one academy in one call. */
export async function approveStudents(req, res) {
  const academyId = pickedAcademy(req.body);
  const ids = pickedIds(req.body.studentIds, {
    message: `Choose 1 to ${MAX_APPROVE} students.`,
    field: 'studentIds',
    max: MAX_APPROVE,
  });
  res.json({ results: approvalsOut(await approveMany(academyId, ids), studentOut) });
}

export async function updateStudent(req, res) {
  const id = idParam(req.params.id, 'student');
  await studentOr404(id);
  const input = studentEditInput(req.body);
  const correction = levelCorrectionInput(req.body);
  const note = optionalText(req.body?.levelNote, 'levelNote', { max: 300 });
  const student = await studentStore.update(id, input, correction && { ...correction, note });
  res.json({ student: studentOut(student) });
}

export async function deleteStudent(req, res) {
  const id = idParam(req.params.id, 'student');
  await studentOr404(id);
  await removeStudent(id);
  res.status(204).end();
}

export async function newStudentLogin(req, res) {
  const id = idParam(req.params.id, 'student');
  const student = await studentOr404(id);
  const channels = channelsInput(req.body?.sendBy);
  res.json({ login: await giveNewLogin(student, channels) });
}

export async function approveStudent(req, res) {
  const id = idParam(req.params.id, 'student');
  // The academy's plan must be running to approve (D-26, D-70); status and login save together (D-72).
  const { student, login } = await approve(id, await studentOr404(id));
  res.json({ student: studentOut(student), login });
}

/**
 * Archive (Academy app #95, AD-21): the Owner archives a student under exactly
 * the rules the Academy app uses (the student lifecycle, D-72). A refusal
 * carries the lifecycle's reason, which the website shows as it is.
 */
export async function archiveStudent(req, res) {
  const id = idParam(req.params.id, 'student');
  await studentOr404(id);
  res.json({ student: studentOut(await archive(id)) });
}

/** Unarchive (#95): only while the academy has a free place; the reason says so when not. */
export async function unarchiveStudent(req, res) {
  const id = idParam(req.params.id, 'student');
  await studentOr404(id);
  res.json({ student: studentOut(await unarchive(id, 'owner')) });
}
