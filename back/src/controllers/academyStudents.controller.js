// AOS26: Academy app Students (app ticket #8 onward, A-06).
//
//   GET /api/academy/students?search=&level=&status=
//     -> { students: [{ id, name, level, levelName, status, statusWords, rollNo }], total,
//          statusChoices, levelChoices }
//   POST /api/academy/students  { name, fatherName, motherName, parentPhone, whatsapp, email,
//                                 level, approve }  -> { student, login? }   (#9)
//   POST /api/academy/students/:id/approve  -> { student, login }          (#9)
//
// Add and send login (approve: true) approves at once; Save for later leaves
// the student Waiting approval (still holding a seat). Approving makes a new
// password, emails it to the parent and returns it once for the screen; it is
// only stored as a hash and blanked in the message log (login.service.js).
//
// Refusals carry `offers` so the app knows which buttons to show: at the
// student limit Buy add-on and Change package, with an ended plan Renew.
//
// The same list as the website's Students page (models/student.model.js),
// always narrowed to the token's academy (#2), never one from the URL.
// statusChoices and levelChoices carry the words for the chips, so the app
// never words a status or a level itself (D-74). Levels are 0 (Pre-level)
// to 8.

import { AppError } from '../utils/httpError.js';
import { academyOf } from '../middlewares/auth.js';
import { studentStore } from '../models/student.model.js';
import { studentInput } from './student.controller.js';
import { approveStudent as approve } from '../services/student.lifecycle.js';
import { STUDENT_STATUS_WORDS, wordsFor } from '../services/words.js';
import { LEVELS, isLevel, levelName } from '../services/question.rules.js';

const MAX_ROWS = 500;

function levelFilter(raw) {
  if (raw === undefined || raw === '') return undefined;
  const n = Number(raw);
  if (!isLevel(n)) throw new AppError(400, 'BAD_LEVEL', 'Choose Pre-level or a level from 1 to 8.', 'level');
  return n;
}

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
  const search = typeof req.query.search === 'string' ? req.query.search.trim().slice(0, 80) : '';
  const { rows, total } = await studentStore.list({
    academyId: academyOf(req),
    search: search || undefined,
    level: levelFilter(req.query.level),
    status: statusFilter(req.query.status),
    limit: MAX_ROWS,
  });
  res.json({
    students: rows.map(studentRow),
    total,
    statusChoices: Object.entries(STUDENT_STATUS_WORDS).map(([value, words]) => ({ value, words })),
    levelChoices: LEVELS.map((value) => ({ value, words: levelName(value) })),
  });
}

// ---- Add and approve (app ticket #9) ------------------------------------------

/**
 * The website's refusals speak to Markitech ("Raise the limit"); the app's
 * speak to the academy, and say which way out to offer.
 */
async function asAcademy(action, words) {
  try {
    return await action();
  } catch (err) {
    if (err instanceof AppError && err.code === 'STUDENT_LIMIT') {
      throw new AppError(
        409,
        'STUDENT_LIMIT',
        'You have used all your student places. Buy an add-on or change your package to add more.',
        null,
        { offers: ['buy_addon', 'change_package'] },
      );
    }
    if (err instanceof AppError && err.code === 'NOT_ACTIVE') {
      throw new AppError(
        409,
        'NOT_ACTIVE',
        `Your plan has ended, so you can't ${words}. Renew your plan to keep going.`,
        null,
        { offers: ['renew'] },
      );
    }
    throw err;
  }
}

function idParam(raw) {
  const n = Number(raw);
  if (!Number.isInteger(n) || n <= 0) throw new AppError(404, 'NOT_FOUND', 'No such student.');
  return n;
}

/** The student, only if it belongs to the token's academy; else 404 (never "forbidden"). */
export async function ownStudent(req) {
  const academyId = academyOf(req);
  const student = await studentStore.findById(idParam(req.params.id));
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
