// AOS26: Academy app Promote tab (app ticket #21).
//
//   GET  /api/academy/promote            students with their marks, and the filter choices
//   POST /api/academy/promote            move the ticked students up one level
//        { studentIds, reason, fromLevels? }: fromLevels is the Level the app
//        showed for each student, e.g. { "12": 3 }. One who has moved since is
//        refused, so two phones can't move a student up twice.
//   GET  /api/academy/promote/messages   messages sent to this academy's families
//        ?search=  student name, test name or what it was ("reminder")
//        ?studentId=  one student's messages (the student page)
//        ?kind=  one kind, in the words of the rows ("Test sent")
//        ?from=  YYYY-MM-DD, that day in India and later
//        ?olderThan=  the next part of the list: the `older` of this one
//        -> { data: rows, older: number | null, kinds: every kind there is }
//        The newest sends first, each one whole: sendId is the same for every
//        family one send went to.
//        Each row: { id, sendId, studentId, studentName, trigger, triggerWords,
//        channel (email | whatsapp | in_app), channelWords, recipient, about,
//        status, seenAt, seenWords ('Seen' | 'Not seen' for in-app, else null),
//        createdAt, sentAt, subject, text } (#98). text is what the family
//        got, for the message detail; null when it wasn't kept (a login,
//        whose password is never stored).
//   POST /api/academy/announcements  { text, level? }  -> { sent, about } (#129)
//        One announcement, in-app to every active student's family, or one
//        level's. Each family's copy is logged with the other messages, under
//        the trigger 'announcement', so Messages lists it.
//
// The filters are marks (the lowest average accuracy %), tests (several)
// and level (one). The system never promotes on its own (D-6).

import { AppError } from '../utils/httpError.js';
import { levelParam, pickedIds, searchParam } from '../utils/listParams.js';
import { idParam, isoDate } from '../utils/validate.js';
import { academyOf } from '../middlewares/auth.js';
import { academyPromoteStore, TOP_LEVEL } from '../models/academyPromote.model.js';
import { tellFamilies } from '../models/levelMove.model.js';
import { asAcademy } from '../services/academy.standing.js';
import { levelName } from '../services/question.rules.js';
import { ALL_FAMILIES_WORDS, TRIGGER_WORDS, wordsFor } from '../services/words.js';
import { familyMessageOut, sendFamilyMessages } from '../services/familyMessage.service.js';
import { notificationStore } from '../models/notification.model.js';

const MAX_ROWS = 500;
const MAX_TESTS = 50;

function marksFilter(raw) {
  if (raw === undefined || raw === '') return undefined;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0 || n > 100) {
    throw new AppError(400, 'BAD_MARKS', 'Marks must be a number from 0 to 100.', 'minAccuracy');
  }
  return n;
}

/** Tests come as ?assessmentIds=1,2,3 (or the key repeated). */
function testsFilter(raw) {
  if (raw === undefined || raw === '') return undefined;
  const parts = (Array.isArray(raw) ? raw : [raw])
    .flatMap((v) => String(v).split(','))
    .filter((v) => v !== '');
  const ids = [...new Set(parts.map(Number))];
  if (ids.length > MAX_TESTS || ids.some((n) => !Number.isInteger(n) || n <= 0)) {
    throw new AppError(400, 'BAD_TESTS', 'Choose tests from the list.', 'assessmentIds');
  }
  return ids.length ? ids : undefined;
}

export function promoteRow(s) {
  const level = Number(s.level);
  return {
    id: Number(s.id),
    name: s.name,
    rollNo: s.roll_no,
    level,
    levelName: levelName(level),
    averageAccuracy: s.avg_accuracy === null ? null : Number(s.avg_accuracy),
    // Marks out of the paper over the same tests (A-13 "avg 46/50"); null
    // when none of the tests' papers can be found.
    averageScore: s.avg_score == null ? null : Number(s.avg_score),
    averageOutOf: s.avg_out_of == null ? null : Number(s.avg_out_of),
    tests: Number(s.tests),
    // Level 8 is the top, so there is nowhere to promote to.
    canPromote: level < TOP_LEVEL,
  };
}

export async function listPromote(req, res) {
  const academyId = academyOf(req);
  const search = searchParam(req.query);
  const filters = {
    level: levelParam(req.query),
    minAccuracy: marksFilter(req.query.minAccuracy),
    assessmentIds: testsFilter(req.query.assessmentIds),
    ...(search ? { search } : {}),
    limit: MAX_ROWS,
  };
  const [rows, tests] = await Promise.all([
    academyPromoteStore.list(academyId, filters),
    academyPromoteStore.tests(academyId),
  ]);
  res.json({
    data: rows.map(promoteRow),
    tests: tests.map((t) => ({
      id: Number(t.id),
      name: t.name,
      levels: (t.levels ?? []).map(Number),
      sentAt: t.sent_at ? new Date(t.sent_at).toISOString() : null,
    })),
  });
}

/** The Level the app showed for each student. An app from before this check sends none. */
function fromLevelsOf(raw) {
  if (raw === undefined) return {};
  const ok = raw && typeof raw === 'object' && Object.values(raw).every(Number.isInteger);
  if (!ok) throw new AppError(400, 'INVALID', 'Load the students again.', 'studentIds');
  return raw;
}

export async function promote(req, res) {
  const academyId = academyOf(req);
  const b = req.body ?? {};
  const ids = pickedIds(b.studentIds, {
    message: 'Choose at least one student.',
    field: 'studentIds',
    max: MAX_ROWS,
  });
  const reason = typeof b.reason === 'string' ? b.reason.trim() : '';
  if (!reason) throw new AppError(400, 'REQUIRED', 'Say why they are promoted.', 'reason');
  if (reason.length > 300)
    throw new AppError(400, 'TOO_LONG', 'Keep the reason under 300 characters.', 'reason');
  const fromLevels = fromLevelsOf(b.fromLevels);
  const moved = await asAcademy(
    () => academyPromoteStore.promote(academyId, ids, reason, fromLevels),
    'promote students',
  );
  await tellFamilies('promote', academyId, moved);
  res.json({
    promoted: moved.map((s) => ({
      ...s,
      fromLevelName: levelName(s.fromLevel),
      toLevelName: levelName(s.toLevel),
    })),
  });
}

/** The trigger codes whose words hold the search, e.g. "remind" -> assessment_reminder. */
function triggersMatching(search) {
  const needle = search.toLowerCase();
  return Object.entries(TRIGGER_WORDS)
    .filter(([, words]) => words.toLowerCase().includes(needle))
    .map(([code]) => code);
}

/** ?kind= holds the words a row shows ("Test sent"): the codes that have them. */
function kindFilter(words) {
  if (!words) return undefined;
  return Object.keys(TRIGGER_WORDS).filter((code) => TRIGGER_WORDS[code] === words);
}

function studentFilter(raw) {
  if (raw === undefined || raw === '') return undefined;
  const n = Number(raw);
  if (!Number.isInteger(n) || n <= 0)
    throw new AppError(400, 'BAD_STUDENT', 'Choose a student.', 'studentId');
  return n;
}

export async function familyMessages(req, res) {
  const academyId = academyOf(req);
  const search = searchParam(req.query);
  const [{ rows, older }, triggers] = await Promise.all([
    notificationStore.familyMessages(academyId, {
      search: search || undefined,
      searchTriggers: search ? triggersMatching(search) : undefined,
      triggers: kindFilter(req.query.kind),
      from: req.query.from ? isoDate(req.query.from, 'from', { label: 'From date' }) : undefined,
      studentId: studentFilter(req.query.studentId),
      olderThan: req.query.olderThan ? idParam(req.query.olderThan, 'message') : undefined,
    }),
    notificationStore.familyMessageTriggers(academyId),
  ]);
  const kinds = [...new Set(triggers.map((t) => wordsFor(TRIGGER_WORDS, t)))].sort();
  res.json({ data: rows.map(familyMessageOut), older, kinds });
}

const MAX_ANNOUNCEMENT = 500;

/**
 * Send one announcement (#129), in-app like every family message (AD-20). A
 * family whose copy fails still leaves the others sent; the reply says how
 * many went.
 */
export async function sendAnnouncement(req, res) {
  const academyId = academyOf(req);
  const b = req.body ?? {};
  const text = typeof b.text === 'string' ? b.text.trim() : '';
  if (!text) throw new AppError(400, 'REQUIRED', 'Write the announcement.', 'text');
  if (text.length > MAX_ANNOUNCEMENT) {
    throw new AppError(400, 'TOO_LONG', `Use at most ${MAX_ANNOUNCEMENT} characters.`, 'text');
  }
  const level = levelParam(b);
  const about = level === undefined ? ALL_FAMILIES_WORDS : levelName(level);
  const audience = await asAcademy(
    () => academyPromoteStore.announcementAudience(academyId, level),
    'send announcements',
  );
  if (audience.length === 0) {
    throw new AppError(
      409,
      'NO_AUDIENCE',
      level === undefined
        ? 'You have no active students yet, so there is nobody to send this to.'
        : `You have no active students in ${about}, so there is nobody to send this to.`,
      'level',
    );
  }
  const { sent } = await sendFamilyMessages(
    audience.map((s) => ({
      trigger: 'announcement',
      academyId,
      studentId: s.id,
      subject: 'Announcement',
      text,
      about,
    })),
  );
  res.status(201).json({ sent, about });
}
