// AOS26: Academy app Students (app ticket #8 onward, A-06).
//
//   GET /api/academy/students?search=&level=&status=
//     -> { students: [{ id, name, level, levelName, status, statusWords, rollNo }], total,
//          allCount, statusChoices: [{ value, words, count }], levelChoices: [{ value, words, count }] }
//   POST /api/academy/students  { name, fatherName, motherName, parentPhone, whatsapp, email,
//                                 level, approve }  -> { student, login? }   (#9)
//   POST /api/academy/students/:id/approve  -> { student, login }          (#9)
//   POST /api/academy/students/approve       { studentIds }  up to 5         (#218)
//     -> { results: [{ id, ok: true, student, username, sent }
//                    | { id, ok: false, name, code, message, offers }] }
//     The passwords are not sent back (services/student.lifecycle.js says why).
//   POST /api/academy/students/import/check  { file }  (#217, file = the .xlsx in base64)
//     -> { ready: [{ row, name, levelName }], toFix: [{ row, name, reasons }],
//          skipped: [{ row, name, reason }], places: { used, limit, free },
//          refusal: null | { code, message, offers } }                       saves nothing
//   POST /api/academy/students/import        { file }
//     -> { added: [student], toFix, skipped }; a refusal is a 409 as above
//   GET  /api/academy/students/:id  -> { student, results, certificates, levelHistory, canDelete,
//                                    loginChannels }  (#10)
//     loginChannels: where a login goes when nobody picks, for the app's check boxes (D-93)
//     each results row has attemptId, which opens Attempt review (#82)
//   PUT    /api/academy/students/:id         { name, fatherName, ... }  -> { student }   (#11)
//   POST   /api/academy/students/:id/login   { sendBy? }  -> { login }  (Send login again, #11)
//   DELETE /api/academy/students/:id         { confirmName }             (#11)
//   POST   /api/academy/students/level       { studentIds, toLevel, reason } -> { changed } (#12)
//   POST   /api/academy/students/:id/archive    -> { student }   (#92)
//   POST   /api/academy/students/:id/unarchive  -> { student }   (#92)
//
// Archive (#92, AD-21): an Archived student can't log in, holds no place in
// the student limit and keeps every result. The list leaves them out unless
// status=archived (the Archived chip); allCount and the title count leave
// them out too. The student page sends canArchive / canUnarchive, each
// { ok } or { ok: false, code, reason }, and a refused archive or unarchive
// is a 409 with that same code and reason (at the limit, with `offers`).
//
// Add and send login (approve: true) approves at once; Save for later leaves
// the student Waiting approval (still holding a seat). Approving makes a new
// password, sends it to the parent (D-93) and returns it once for the screen; it is
// only stored as a hash and blanked in the message log (login.service.js).
//
// Refusals carry `offers` so the app knows which buttons to show: at the
// student limit Buy add-on and Change package, with an ended plan Renew.
//
// The same list as the website's Students page (models/student.model.js),
// always narrowed to the token's academy (#2), never one from the URL.
// statusChoices and levelChoices carry the words for the chips, so the app
// never words a status or a level itself (D-74). Levels are 0 (Pre-level)
// to 8. total counts the rows that match the filters; allCount and each
// status choice's count are for the whole academy, whatever the filters, so
// the title and the chips (A-07, "Students (82)", "Waiting 3") stay put.

import { AppError } from '../utils/httpError.js';
import { levelParam, pickedIds, searchParam } from '../utils/listParams.js';
import { idParam } from '../utils/validate.js';
import { academyOf } from '../middlewares/auth.js';
import { studentStore } from '../models/student.model.js';
import { sumTypesOut, sumTypeStore } from '../models/sumTypes.model.js';
import { academyStudentStore } from '../models/academyStudent.model.js';
import { tellFamilies } from '../models/levelMove.model.js';
import { studentEditInput, studentInput } from '../services/student.input.js';
import {
  MAX_APPROVE,
  approvalsOut,
  approveStudent as approve,
  approveStudents as approveMany,
  archiveDecisions,
  archiveStudent as archive,
  deleteDecision,
  giveNewLogin,
  removeStudent,
  unarchiveStudent as unarchive,
} from '../services/student.lifecycle.js';
import { checkImport, importCheckOut, importStudents } from '../services/student.import.js';
import { asAcademy, inAppWords } from '../services/academy.standing.js';
import { channelsInput, studentLoginChannels } from '../services/login.service.js';
import { STUDENT_STATUS_WORDS, wordsFor } from '../services/words.js';
import { LEVELS, isLevel, levelName } from '../services/question.rules.js';
import { averagePercent, shownPercent } from '../utils/percent.js';

const MAX_ROWS = 500;

function statusFilter(raw) {
  if (raw === undefined || raw === '') return undefined;
  if (!Object.hasOwn(STUDENT_STATUS_WORDS, raw)) {
    throw new AppError(400, 'BAD_STATUS', 'Choose a status from the list.', 'status');
  }
  return raw;
}

export function studentRow(s) {
  return {
    id: Number(s.id),
    name: s.name,
    level: Number(s.level),
    levelName: levelName(Number(s.level)),
    status: s.status,
    statusWords: wordsFor(STUDENT_STATUS_WORDS, s.status),
    rollNo: s.roll_no,
  };
}

export async function listStudents(req, res) {
  const search = searchParam(req.query);
  const academyId = academyOf(req);
  const filter = {
    academyId,
    search: search || undefined,
    level: levelParam(req.query),
    status: statusFilter(req.query.status),
    hideArchived: true,
    limit: MAX_ROWS,
  };
  const [{ rows, total }, counts, levelCounts] = await Promise.all([
    studentStore.list(filter),
    studentStore.countByStatus(academyId),
    studentStore.countByLevel(academyId),
  ]);
  res.json({
    students: rows.map(studentRow),
    total,
    // Archived students are counted only on their own chip.
    allCount: Object.entries(counts)
      .filter(([status]) => status !== 'archived')
      .reduce((sum, [, n]) => sum + n, 0),
    statusChoices: Object.entries(STUDENT_STATUS_WORDS).map(([value, words]) => ({
      value,
      words,
      count: counts[value] ?? 0,
    })),
    // Each level chip's count, archived left out, whatever the filters (#126).
    levelChoices: LEVELS.map((value) => ({ value, words: levelName(value), count: levelCounts[value] ?? 0 })),
  });
}

// ---- Add and approve (app ticket #9) ------------------------------------------

/** The student, only if it belongs to the token's academy; else 404 (never "forbidden"). */
export async function ownStudent(req) {
  const academyId = academyOf(req);
  const student = await studentStore.findById(idParam(req.params.id, 'student'));
  if (!student || Number(student.academy_id) !== academyId) {
    throw new AppError(404, 'NOT_FOUND', 'No such student.');
  }
  return student;
}

export async function addStudent(req, res) {
  const academyId = academyOf(req);
  const input = studentInput(req.body);
  const sendLoginNow = req.body?.approve === true;
  const created = await asAcademy(() => studentStore.create({ ...input, academyId }), 'add students');
  if (!sendLoginNow) {
    res.status(201).json({ student: studentRow(created) });
    return;
  }
  const { student, login } = await asAcademy(() => approve(created.id, created), 'approve students');
  res.status(201).json({ student: studentRow(student), login });
}

export async function approveStudent(req, res) {
  const before = await ownStudent(req);
  const { student, login } = await asAcademy(() => approve(Number(before.id), before), 'approve students');
  res.json({ student: studentRow(student), login });
}

/** Approve and send the login of a few waiting students in one call (#218). */
export async function approveStudents(req, res) {
  const ids = pickedIds(req.body?.studentIds, {
    message: `Choose 1 to ${MAX_APPROVE} students.`,
    field: 'studentIds',
    max: MAX_APPROVE,
  });
  const results = await approveMany(academyOf(req), ids, (err) => inAppWords(err, 'approve students'));
  res.json({ results: approvalsOut(results, studentRow) });
}

// ---- Student import (#217) ------------------------------------------------------

/** What an Excel file would add, and which rows need fixing. Saves nothing. */
export async function checkStudentImport(req, res) {
  res.json(importCheckOut(await checkImport(academyOf(req), req.body?.file, 'academy')));
}

/** Adds the file's good rows, Waiting approval. */
export async function addStudentImport(req, res) {
  const { added, toFix, skipped } = await importStudents(academyOf(req), req.body?.file, 'academy');
  res.status(201).json({ added: added.map(studentRow), toFix, skipped });
}

// ---- Student page (app ticket #10) ------------------------------------------------

/** Every detail the student page shows. Never the password hash. */
export function studentDetail(s) {
  return {
    ...studentRow(s),
    fatherName: s.father_name ?? null,
    motherName: s.mother_name ?? null,
    parentPhone: s.parent_phone ?? null,
    whatsapp: s.whatsapp ?? null,
    email: s.email ?? null,
    username: s.login_username ?? null,
    hasLogin: Boolean(s.has_login),
    addedAt: s.created_at ?? null,
    archivedAt: s.archived_at ? new Date(s.archived_at).toISOString() : null,
  };
}

export async function getStudent(req, res) {
  const student = await ownStudent(req);
  const id = Number(student.id);
  const [results, history, certificates, canDelete, { canArchive, canUnarchive }] = await Promise.all([
    studentStore.results(id),
    studentStore.levelHistory(id),
    academyStudentStore.certificates(id, academyOf(req)),
    deleteDecision(id),
    archiveDecisions(id),
  ]);
  res.json({
    student: studentDetail(student),
    // Oldest first, so the growth graph reads left to right.
    results: results.map((r) => {
      const level = Number(r.level); // the Level of the paper they sat
      return {
        // Opens Attempt review (#82).
        attemptId: Number(r.id),
        assessmentId: Number(r.assessment_id),
        name: r.assessment_name,
        takenAt: new Date(r.taken_at).toISOString(),
        level,
        levelName: levelName(level),
        score: r.score === null ? null : Number(r.score),
        outOf: Number(r.out_of),
        accuracyPercent: shownPercent(r.accuracy_percent),
        timeTakenSeconds: r.time_taken_seconds === null ? null : Number(r.time_taken_seconds),
        autoSubmitted: r.status === 'auto_submitted',
      };
    }),
    averageAccuracyPercent: averagePercent(results.map((r) => r.accuracy_percent)),
    certificates: certificates.map((c) => ({
      id: Number(c.id),
      title:
        c.to_level === null || c.to_level === undefined
          ? c.competition_name
          : `Promoted to ${levelName(Number(c.to_level))}`,
      levelName: levelName(Number(c.level)),
      rankInLevel: c.rank_in_level === null ? null : Number(c.rank_in_level),
      fileUrl: c.file_url ?? null,
      createdAt: new Date(c.created_at).toISOString(),
    })),
    // May the academy delete this student, and if not, why (D-72). The app
    // shows the reason as it is.
    canDelete,
    // May the academy archive or unarchive this student (#92, AD-21).
    canArchive,
    canUnarchive,
    loginChannels: studentLoginChannels(),
    levelHistory: history.map((h) => ({
      fromLevelName: levelName(Number(h.from_level)),
      toLevelName: levelName(Number(h.to_level)),
      note: h.note ?? null,
      changedAt: new Date(h.created_at).toISOString(),
    })),
  });
}

/** How many of the latest tests "Strong and weak sums" looks at. */
const SUM_TESTS = 5;

/** Accuracy for each type of sum over the student's latest tests (D-95). */
export async function getStudentSums(req, res) {
  const student = await ownStudent(req);
  const { tests, rows } = await sumTypeStore.forStudent(Number(student.id), { last: SUM_TESTS });
  res.json({ sums: { tests, types: sumTypesOut(rows) } });
}

// ---- Edit, Send login again, Delete (app ticket #11) --------------------------------

/**
 * Edit the details. A level sent with them is left out: changing it is its own
 * action with a reason (#12).
 */
export async function updateStudent(req, res) {
  const before = await ownStudent(req);
  const student = await studentStore.update(Number(before.id), studentEditInput(req.body));
  res.json({ student: studentDetail(student) });
}

/** A new password, sent to the parent and shown once. Without sendBy, on every channel set up (D-93). */
export async function sendLoginAgain(req, res) {
  const student = await ownStudent(req);
  const channels = req.body?.sendBy === undefined ? studentLoginChannels() : channelsInput(req.body.sendBy);
  res.json({ login: await giveNewLogin(student, channels) });
}

/**
 * Delete, after the academy types the student's name exactly. The server's
 * delete rule (services/student.lifecycle.js, D-72) decides; a refusal
 * carries its reason.
 */
export async function deleteStudent(req, res) {
  const student = await ownStudent(req);
  const typed = typeof req.body?.confirmName === 'string' ? req.body.confirmName.trim() : '';
  if (typed !== student.name.trim()) {
    throw new AppError(
      400,
      'NAME_MISMATCH',
      `Type ${student.name} exactly to delete this student.`,
      'confirmName',
    );
  }
  await removeStudent(Number(student.id));
  res.status(204).end();
}

// ---- Change level (app ticket #12) --------------------------------------------

/**
 * One new level with one reason for one or many students, up or down, each
 * saved in the Level history. The system never moves anyone on its own (D-6).
 */
export async function changeLevel(req, res) {
  const academyId = academyOf(req);
  const b = req.body ?? {};
  const ids = pickedIds(b.studentIds, {
    message: 'Choose at least one student.',
    field: 'studentIds',
    max: MAX_ROWS,
  });
  if (!isLevel(b.toLevel)) throw new AppError(400, 'REQUIRED', 'Choose the new level.', 'toLevel');
  const reason = typeof b.reason === 'string' ? b.reason.trim() : '';
  if (!reason) throw new AppError(400, 'REQUIRED', 'Say why the level changes.', 'reason');
  if (reason.length > 300)
    throw new AppError(400, 'TOO_LONG', 'Keep the reason under 300 characters.', 'reason');
  const moved = await asAcademy(
    () => academyStudentStore.changeLevel(academyId, ids, b.toLevel, reason),
    'change levels',
  );
  await tellFamilies('changeLevel', academyId, moved);
  res.json({ changed: moved.length, toLevel: b.toLevel, toLevelName: levelName(b.toLevel) });
}

// ---- Archive and unarchive (app ticket #92, AD-21) ------------------------------

/** Archive: the student lifecycle (D-72) decides, and a refusal carries its reason. */
export async function archiveStudent(req, res) {
  const before = await ownStudent(req);
  const student = await archive(Number(before.id));
  res.json({ student: studentDetail(student) });
}

/** Unarchive, only while the academy has a free place; at the limit, say the ways out. */
export async function unarchiveStudent(req, res) {
  const before = await ownStudent(req);
  try {
    const student = await unarchive(Number(before.id));
    res.json({ student: studentDetail(student) });
  } catch (err) {
    if (err instanceof AppError && err.code === 'STUDENT_LIMIT') {
      throw new AppError(409, 'STUDENT_LIMIT', err.message, null, {
        offers: ['buy_addon', 'change_package'],
      });
    }
    throw err;
  }
}
