// AOS26: Academy app assessments (app #16): the Assessments list, the New
// assessment form's facts, and drafts (details, students, counts per level).
// No route here returns question text (D-46). Sending comes with #17.

import { academyOf } from '../middlewares/auth.js';
import { academyAssessmentStore } from '../models/academyAssessment.model.js';
import { asAcademy } from './academyStudents.controller.js';
import {
  countsOut,
  DEFAULT_TIME_LIMIT_MINUTES,
  levelMixes,
  MAX_TIME_LIMIT_MINUTES,
  validateDraft,
} from '../services/academy.assessment.js';
import { LEVELS, levelName } from '../services/question.rules.js';
import { ASSESSMENT_STATUS_WORDS, wordsFor } from '../services/words.js';
import { AppError } from '../utils/httpError.js';
import { idParam } from '../utils/validate.js';

function assessmentOut(row) {
  const levels = (row.levels ?? []).map(Number);
  return {
    id: Number(row.id),
    code: row.public_code,
    name: row.name,
    status: row.status,
    statusWords: wordsFor(ASSESSMENT_STATUS_WORDS, row.status),
    levels,
    levelNames: levels.map(levelName),
    timeLimitMinutes: Number(row.time_limit_minutes),
    endsAt: row.ends_at ?? null,
    studentCount: Number(row.student_count ?? 0),
    tookCount: Number(row.took_count ?? 0),
    sentAt: row.sent_at ?? null,
    closedAt: row.closed_at ?? null,
    createdAt: row.created_at,
  };
}

function creditsLeft(academy) {
  return Math.max(0, Number(academy?.credits_total ?? 0) - Number(academy?.credits_used ?? 0));
}

/** GET /api/academy/assessments: drafts, running and closed. */
export async function listAssessments(req, res) {
  const rows = await academyAssessmentStore.list(academyOf(req));
  res.json({ assessments: rows.map(assessmentOut) });
}

/**
 * GET /api/academy/assessments/new: what the 4 steps start from. Credits
 * left, active students with level chips, and each level's usual mix with the
 * types it offers (AD-11). No questions.
 */
export async function newAssessmentForm(req, res) {
  const { academy, students, levelCounts } = await academyAssessmentStore.formFacts(academyOf(req));
  res.json({
    defaults: { timeLimitMinutes: DEFAULT_TIME_LIMIT_MINUTES, maxTimeLimitMinutes: MAX_TIME_LIMIT_MINUTES },
    creditsLeft: creditsLeft(academy),
    students: students.map((s) => ({
      id: Number(s.id),
      name: s.name,
      rollNo: s.roll_no,
      level: Number(s.level),
      levelName: levelName(Number(s.level)),
    })),
    levels: levelMixes(levelCounts),
    levelChoices: LEVELS.map((value) => ({ value, words: levelName(value) })),
  });
}

/** GET /api/academy/assessments/:id: one of this academy's assessments. */
export async function getAssessment(req, res) {
  const id = idParam(req.params.id, 'assessment');
  const row = await academyAssessmentStore.find(academyOf(req), id);
  if (!row) throw new AppError(404, 'NOT_FOUND', 'No such assessment.');
  res.json({
    assessment: {
      ...assessmentOut(row),
      countsByLevel: countsOut(row.counts_by_level),
      students: row.students.map((s) => ({
        id: Number(s.id),
        name: s.name,
        level: Number(s.level),
        levelName: levelName(Number(s.level)),
      })),
    },
  });
}

async function checkedDraft(academyId, body) {
  const { students, levelCounts } = await academyAssessmentStore.formFacts(academyId);
  const studentLevels = new Map(students.map((s) => [Number(s.id), Number(s.level)]));
  const bankByLevel = Object.fromEntries(levelCounts.map((r) => [Number(r.level), r]));
  const { errors, value } = validateDraft(body, { bankByLevel, studentLevels });
  const first = Object.keys(errors)[0];
  if (first) throw new AppError(400, 'INVALID', errors[first], first, { errors });
  return value;
}

/** POST /api/academy/assessments: save as draft. Needs a running plan. */
export async function createDraft(req, res) {
  const academyId = academyOf(req);
  const draft = await checkedDraft(academyId, req.body);
  const id = await asAcademy(
    () => academyAssessmentStore.saveDraft(academyId, null, draft, req.user?.sub ?? null),
    'make assessments',
  );
  const row = await academyAssessmentStore.find(academyId, id);
  res
    .status(201)
    .json({ assessment: { ...assessmentOut(row), countsByLevel: countsOut(row.counts_by_level) } });
}

/** PUT /api/academy/assessments/:id: change a draft. */
export async function updateDraft(req, res) {
  const academyId = academyOf(req);
  const id = idParam(req.params.id, 'assessment');
  const draft = await checkedDraft(academyId, req.body);
  await asAcademy(() => academyAssessmentStore.saveDraft(academyId, id, draft, null), 'make assessments');
  const row = await academyAssessmentStore.find(academyId, id);
  res.json({ assessment: { ...assessmentOut(row), countsByLevel: countsOut(row.counts_by_level) } });
}
