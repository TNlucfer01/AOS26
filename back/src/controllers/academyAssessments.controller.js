// AOS26: Academy app assessments (app #16): the Assessments list, the New
// assessment form's facts, drafts (details, students, counts per level) and
// Send (#17). No route here returns question text (D-46), except Attempt
// review: the paper inside one handed-in attempt (AD-22, app #82).

import { config } from '../config/env.js';
import { academyOf } from '../middlewares/auth.js';
import { academyAssessmentStore } from '../models/academyAssessment.model.js';
import { asAcademy } from './academyStudents.controller.js';
import {
  assessmentReminderMessage,
  assessmentSentMessage,
  attemptReview,
  countsOut,
  DEFAULT_TIME_LIMIT_MINUTES,
  hardestQuestionDetail,
  hardestQuestionsByLevel,
  levelMixes,
  MAX_TIME_LIMIT_MINUTES,
  resultsByLevel,
  validateAddedStudents,
  validateDraft,
  validateNewEnd,
} from '../services/academy.assessment.js';
import { isLevel, LEVELS, levelName } from '../services/question.rules.js';
import { ASSESSMENT_STATUS_WORDS, wordsFor } from '../services/words.js';
import { IN_APP, sendMessage } from '../services/messaging.service.js';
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

/** Credits left to spend: the pool less used and held credits (app #17). */
function creditsLeft(academy) {
  return Math.max(
    0,
    Number(academy?.credits_total ?? 0) -
      Number(academy?.credits_used ?? 0) -
      Number(academy?.credits_held ?? 0),
  );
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

/** The Student app link for one assessment, in parents' messages. */
export function studentAppLink(code) {
  return `${config.studentAppUrl}/assessments/${encodeURIComponent(code)}`;
}

/**
 * Messages each picked student's family in-app (the family's inbox in the
 * Student app, #98, AD-20) with the test name, end time and the Student app
 * link. No email or WhatsApp: only the Student login goes that way.
 * Never throws: a failed message is in the message log for the owner.
 */
export async function messageParents(students, { assessment, academyName, academyId, trigger, format }) {
  const link = studentAppLink(assessment.public_code);
  const tasks = [];
  for (const s of students) {
    const msg = format({
      studentName: s.name,
      academyName,
      assessmentName: assessment.name,
      endsAt: assessment.ends_at,
      minutes: Number(assessment.time_limit_minutes),
      link,
    });
    tasks.push(
      sendMessage({
        channel: IN_APP,
        trigger,
        academyId,
        studentId: Number(s.id),
        subject: msg.subject,
        text: msg.text,
        about: assessment.name,
        // One message per student per Send (or per Remind press); the channel
        // stays on the end of the key, as for the other channels.
        periodKey: `${trigger}:${assessment.id}:${s.id}:${IN_APP}`,
      }),
    );
  }
  const results = await Promise.all(tasks.map((t) => t.catch(() => ({ status: 'failed' }))));
  return {
    sent: results.filter((r) => r.status === 'sent').length,
    failed: results.filter((r) => r.status === 'failed').length,
  };
}

/**
 * POST /api/academy/assessments/:id/send (#17): holds the credits, copies
 * the questions per level and messages each parent. Refuses when credits are
 * short, with how many are missing and the ways out.
 */
export async function sendAssessment(req, res) {
  const academyId = academyOf(req);
  const id = idParam(req.params.id, 'assessment');
  const { assessment, academyName, students } = await asAcademy(
    () => academyAssessmentStore.send(academyId, id),
    'send assessments',
  );
  const messages = await messageParents(students, {
    assessment,
    academyName,
    academyId,
    trigger: 'assessment_sent',
    format: assessmentSentMessage,
  });
  const row = await academyAssessmentStore.find(academyId, id);
  res.json({ assessment: assessmentOut(row), creditsHeld: Number(assessment.credits_held), messages });
}

/**
 * GET /api/academy/assessments/:id/results (#18): grouped by level, sorted
 * by marks, with Rank in Level N; Not taken yet at the bottom.
 */
export async function assessmentResults(req, res) {
  const id = idParam(req.params.id, 'assessment');
  const found = await academyAssessmentStore.results(academyOf(req), id);
  if (!found) throw new AppError(404, 'NOT_FOUND', 'No such assessment.');
  const t = found.assessment;
  const tookCountByLevel = {};
  for (const a of found.attempts) {
    if (a.status === 'submitted' || a.status === 'auto_submitted') {
      const lvl = Number(a.level);
      tookCountByLevel[lvl] = (tookCountByLevel[lvl] ?? 0) + 1;
    }
  }
  const hardestByLevel = hardestQuestionsByLevel(
    found.questions ?? [],
    found.answers ?? [],
    tookCountByLevel,
  );
  res.json({
    assessment: {
      id: Number(t.id),
      name: t.name,
      status: t.status,
      statusWords: wordsFor(ASSESSMENT_STATUS_WORDS, t.status),
      endsAt: t.ends_at ?? null,
      timeLimitMinutes: Number(t.time_limit_minutes),
    },
    ...resultsByLevel(found.attempts, found.outOfByLevel, hardestByLevel),
  });
}

/**
 * GET /api/academy/assessments/:id/hardest-questions/:level/:position (#83 / #97, AD-23):
 * one hardest question's wrong students and what they answered.
 */
export async function getHardestQuestion(req, res) {
  const id = idParam(req.params.id, 'assessment');
  const level = Number(req.params.level);
  if (!Number.isInteger(level) || !isLevel(level)) {
    throw new AppError(400, 'INVALID', 'Level must be 0 to 8.', 'level');
  }
  const position = idParam(req.params.position, 'position');
  const found = await academyAssessmentStore.hardestQuestion(academyOf(req), id, level, position);
  if (!found) throw new AppError(404, 'NOT_FOUND', 'No such question.');
  res.json(hardestQuestionDetail(found));
}

/**
 * GET /api/academy/attempts/:id (#82, AD-22): one handed-in assessment
 * attempt question by question. 404 for another academy's attempt or one not
 * handed in yet.
 */
export async function getAttemptReview(req, res) {
  const id = idParam(req.params.id, 'attempt');
  const found = await academyAssessmentStore.attemptReview(academyOf(req), id);
  if (!found) throw new AppError(404, 'NOT_FOUND', 'No such attempt.');
  res.json(attemptReview(found));
}

/**
 * POST /api/academy/assessments/:id/remind (#18): messages only the parents
 * of students who haven't taken it, while it is running.
 */
export async function remindNotTaken(req, res) {
  const academyId = academyOf(req);
  const id = idParam(req.params.id, 'assessment');
  const found = await academyAssessmentStore.results(academyId, id);
  if (!found) throw new AppError(404, 'NOT_FOUND', 'No such assessment.');
  const t = found.assessment;
  if (t.status !== 'sent') {
    throw new AppError(
      409,
      'NOT_RUNNING',
      t.status === 'draft'
        ? 'Send the assessment first.'
        : 'This assessment has closed, so there is nothing to remind.',
    );
  }
  const notTaken = found.attempts.filter((a) => !['submitted', 'auto_submitted'].includes(a.status));
  // A new key each time, so the academy can remind again later.
  const messages = await messageParents(
    notTaken.map((a) => ({
      id: a.student_id,
      name: a.name,
      email: a.email,
      whatsapp: a.whatsapp,
      parent_phone: a.parent_phone,
    })),
    {
      assessment: { ...t, id: `${t.id}:${Date.now()}` },
      academyName: t.academy_name ?? '',
      academyId,
      trigger: 'assessment_reminder',
      format: assessmentReminderMessage,
    },
  );
  res.json({ reminded: notTaken.length, messages });
}

// ---- End time and Close early (app #19, AD-12) ------------------------------

/** The academy's running assessment, or 404 / 409 NOT_RUNNING. */
async function runningAssessment(academyId, id) {
  const row = await academyAssessmentStore.find(academyId, id);
  if (!row) throw new AppError(404, 'NOT_FOUND', 'No such assessment.');
  if (row.status !== 'sent') {
    throw new AppError(
      409,
      'NOT_RUNNING',
      row.status === 'draft' ? 'Send the assessment first.' : 'This assessment has already closed.',
    );
  }
  return row;
}

/**
 * POST /api/academy/assessments/:id/close (#19): Close early. Students who
 * never started get their credit back; one who has started keeps their
 * full minutes, then is auto-submitted.
 */
export async function closeAssessment(req, res) {
  const academyId = academyOf(req);
  const id = idParam(req.params.id, 'assessment');
  await runningAssessment(academyId, id);
  const { creditsReturned } = await academyAssessmentStore.close(academyId, id);
  const row = await academyAssessmentStore.find(academyId, id);
  res.json({ assessment: assessmentOut(row), creditsReturned });
}

// ---- Add or remove students after Send (app #20, AD-14) ---------------------

/**
 * POST /api/academy/assessments/:id/students (#20): adds students until the
 * end. Holds a credit each (refused when short, like Send) and messages
 * their parents with the Send message.
 */
export async function addStudents(req, res) {
  const academyId = academyOf(req);
  const id = idParam(req.params.id, 'assessment');
  const { studentIds, error } = validateAddedStudents(req.body?.studentIds);
  if (error) throw new AppError(400, 'INVALID', error, 'studentIds');
  const { assessment, academyName, students } = await asAcademy(
    () => academyAssessmentStore.addStudents(academyId, id, studentIds),
    'send assessments',
  );
  const messages = await messageParents(students, {
    assessment,
    academyName,
    academyId,
    trigger: 'assessment_sent',
    format: assessmentSentMessage,
  });
  const row = await academyAssessmentStore.find(academyId, id);
  res.json({ assessment: assessmentOut(row), added: students.length, messages });
}

/**
 * DELETE /api/academy/assessments/:id/students/:studentId (#20): removes a
 * student who hasn't started; their credit comes back.
 */
export async function removeStudent(req, res) {
  const academyId = academyOf(req);
  const id = idParam(req.params.id, 'assessment');
  const studentId = idParam(req.params.studentId, 'student');
  const { creditsReturned } = await academyAssessmentStore.removeStudent(academyId, id, studentId);
  const row = await academyAssessmentStore.find(academyId, id);
  res.json({ assessment: assessmentOut(row), creditsReturned });
}

/** POST /api/academy/assessments/:id/end-time (#19): move the end time while it is running. */
export async function moveEndTime(req, res) {
  const academyId = academyOf(req);
  const id = idParam(req.params.id, 'assessment');
  await runningAssessment(academyId, id);
  const { endsAt, error } = validateNewEnd(req.body?.endsAt);
  if (error) throw new AppError(400, 'INVALID', error, 'endsAt');
  await academyAssessmentStore.moveEnd(academyId, id, endsAt);
  const row = await academyAssessmentStore.find(academyId, id);
  res.json({ assessment: assessmentOut(row) });
}
