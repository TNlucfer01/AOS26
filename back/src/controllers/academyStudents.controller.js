// AOS26: Academy app Students (app ticket #8 onward, A-06).
//
//   GET /api/academy/students?search=&level=&status=
//     -> { students: [{ id, name, level, levelName, status, statusWords, rollNo }], total,
//          statusChoices, levelChoices }
//
// The same list as the website's Students page (models/student.model.js),
// always narrowed to the token's academy (#2), never one from the URL.
// statusChoices and levelChoices carry the words for the chips, so the app
// never words a status or a level itself (D-74). Levels are 0 (Pre-level)
// to 8.

import { AppError } from '../utils/httpError.js';
import { academyOf } from '../middlewares/auth.js';
import { studentStore } from '../models/student.model.js';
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
