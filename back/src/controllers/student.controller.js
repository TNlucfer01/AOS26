// AOS26: M07 students, owner side (Students page and each academy's
// Students tab).
//
//   GET    /api/owner/students?search=&academyId=&level=&page=   the Students table
//   GET    /api/owner/students/export.csv                        the same as CSV
//   POST   /api/owner/students                                   Add student
//   GET    /api/owner/students/:id                               S-14 portfolio: student, results, level history, messages
//   PUT    /api/owner/students/:id                               Edit student
//   DELETE /api/owner/students/:id                               Delete (a real delete, 12 Dec)
//   POST   /api/owner/students/:id/new-login                     Reset password / Send login
//
// Levels: 0 = Pre-level, then Level 1 to Level 8 (Figma question bank).
// The student's username is their roll number (AB10001, ...).

import { AppError } from '../utils/httpError.js';
import { email, idParam, mobileNumber, optionalText, requiredText } from '../utils/validate.js';
import { studentStore } from '../models/student.model.js';
import { notificationStore, messageOut } from '../models/notification.model.js';
import { channelsInput } from '../services/login.service.js';
import { STUDENT_STATUS_WORDS, wordsFor } from '../services/words.js';
import {
  approveStudent as approve,
  archiveDecisions,
  archiveStudent as archive,
  unarchiveStudent as unarchive,
  deleteDecision,
  giveNewLogin,
  removeStudent,
} from '../services/student.lifecycle.js';
import { sendCsv } from '../utils/csv.js';
import { indiaDay } from '../utils/indiaTime.js';
import { sortParam, pageSizeParam } from '../utils/sort.js';
import { LEVELS, levelName } from '../services/question.rules.js';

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
  };
}

function levelInput(value) {
  if (!LEVELS.includes(value)) throw new AppError(400, 'REQUIRED', 'Choose a level.', 'level');
  return value;
}

// A person's name: letters, spaces, dots, apostrophes and hyphens only
// (so "R. K. Priya" and "D'Souza" are fine, "Priya123" is not).
function personName(value, field, label) {
  const text = requiredText(value, field, { label, max: 80 });
  if (!/^[\p{L}][\p{L} .'-]*$/u.test(text)) {
    throw new AppError(400, 'INVALID_NAME', `${label} can only have letters, spaces and . ' -`, field);
  }
  return text;
}

// Every field is required (owner's rule, 12 Dec): nothing is optional.
export function studentInput(b = {}) {
  return {
    name: personName(b.name, 'name', "Student's name"),
    fatherName: personName(b.fatherName, 'fatherName', "Father's name"),
    motherName: personName(b.motherName, 'motherName', "Mother's name"),
    parentPhone: mobileNumber(b.parentPhone, 'parentPhone'),
    whatsapp: mobileNumber(b.whatsapp, 'whatsapp'),
    email: email(b.email, 'email'),
    level: levelInput(b.level),
  };
}

// The statuses the Status filter takes: the same ones the server has words for (D-80).
const STUDENT_STATUSES = Object.keys(STUDENT_STATUS_WORDS);

function filters(q) {
  const level = q.level === undefined || q.level === '' ? undefined : Number(q.level);
  return {
    search: typeof q.search === 'string' ? q.search.trim().slice(0, 80) : '',
    academyId: q.academyId ? idParam(q.academyId, 'academy') : undefined,
    level: LEVELS.includes(level) ? level : undefined,
    status: STUDENT_STATUSES.includes(q.status) ? q.status : undefined,
    sort: sortParam(q),
  };
}

async function studentOr404(id) {
  const student = await studentStore.findById(id);
  if (!student) throw new AppError(404, 'NOT_FOUND', 'No such student.');
  return student;
}

export async function listStudents(req, res) {
  const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
  const pageSize = pageSizeParam(req.query, PAGE_SIZE);
  const { rows, total } = await studentStore.list({
    ...filters(req.query),
    limit: pageSize,
    offset: (page - 1) * pageSize,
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
  const [history, messages, results, counts, canDelete, archiveRules] = await Promise.all([
    studentStore.levelHistory(id),
    notificationStore.listForStudent(id),
    studentStore.results(id),
    studentStore.deleteCounts(id),
    deleteDecision(id),
    archiveDecisions(id),
  ]);
  res.json({
    student: studentOut(student),
    // S-14 portfolio: tests taken, oldest first (for the growth graph).
    results: results.map((r) => ({
      id: Number(r.id),
      assessmentId: Number(r.assessment_id),
      name: r.assessment_name,
      code: r.public_code,
      levels: r.levels,
      takenAt: r.taken_at,
      score: r.score,
      outOf: Number(r.out_of),
      accuracyPercent: r.accuracy_percent === null ? null : Number(r.accuracy_percent),
      timeTakenSeconds: r.time_taken_seconds,
      autoSubmitted: r.status === 'auto_submitted',
    })),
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

export async function createStudent(req, res) {
  const b = req.body ?? {};
  if (!Number.isInteger(b.academyId)) throw new AppError(400, 'REQUIRED', 'Choose an academy.', 'academyId');
  const input = studentInput(b);
  const student = await studentStore.create({ ...input, academyId: b.academyId });
  // Newly created students start in waiting_approval with no password yet;
  // approving them activates them and generates + emails their login.
  res.status(201).json({ student: studentOut(student) });
}

export async function updateStudent(req, res) {
  const id = idParam(req.params.id, 'student');
  await studentOr404(id);
  const input = studentInput(req.body);
  const note = optionalText(req.body?.levelNote, 'levelNote', { max: 300 });
  res.json({ student: studentOut(await studentStore.update(id, input, note)) });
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
  res.json({ student: studentOut(await unarchive(id)) });
}
