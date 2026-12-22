// AOS26: Academy app Promote tab (app ticket #21).
//
//   GET  /api/academy/promote            students with their marks, and the filter choices
//   POST /api/academy/promote            move the ticked students up one level
//   GET  /api/academy/promote/messages   messages sent to this academy's families
//        ?search=  student name, test name or what it was ("reminder")
//        ?studentId=  one student's messages (the student page)
//        Each row: { id, studentId, studentName, trigger, triggerWords,
//        channel (email | whatsapp | in_app), channelWords, recipient, about,
//        status, seenAt, seenWords ('Seen' | 'Not seen' for in-app, else null),
//        createdAt, sentAt } (#98)
//   POST /api/academy/announcements  { text, level? }  -> { sent, about } (#129)
//        One announcement, in-app to every active student's family, or one
//        level's. Each family's copy is logged with the other messages, under
//        the trigger 'announcement', so Messages lists it.
//
// The filters are marks (the lowest average accuracy %), tests (several)
// and level (one). The system never promotes on its own (D-6).

import { AppError } from '../utils/httpError.js';
import { academyOf } from '../middlewares/auth.js';
import { academyPromoteStore, TOP_LEVEL } from '../models/academyPromote.model.js';
import { asAcademy } from './academyStudents.controller.js';
import { isLevel, levelName } from '../services/question.rules.js';
import { ALL_FAMILIES_WORDS, CHANNEL_WORDS, SEEN_WORDS, TRIGGER_WORDS, wordsFor } from '../services/words.js';
import { IN_APP, sendMessage } from '../services/messaging.service.js';

const MAX_ROWS = 500;
const MAX_TESTS = 50;

function levelFilter(raw) {
  if (raw === undefined || raw === '') return undefined;
  const n = Number(raw);
  if (!isLevel(n)) throw new AppError(400, 'BAD_LEVEL', 'Choose Pre-level or a level from 1 to 8.', 'level');
  return n;
}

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
  const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
  const filters = {
    level: levelFilter(req.query.level),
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

export async function promote(req, res) {
  const academyId = academyOf(req);
  const b = req.body ?? {};
  const ids = Array.isArray(b.studentIds) ? [...new Set(b.studentIds.map(Number))] : [];
  if (ids.length === 0 || ids.length > MAX_ROWS || ids.some((n) => !Number.isInteger(n) || n <= 0)) {
    throw new AppError(400, 'REQUIRED', 'Choose at least one student.', 'studentIds');
  }
  const reason = typeof b.reason === 'string' ? b.reason.trim() : '';
  if (!reason) throw new AppError(400, 'REQUIRED', 'Say why they are promoted.', 'reason');
  if (reason.length > 300)
    throw new AppError(400, 'TOO_LONG', 'Keep the reason under 300 characters.', 'reason');
  const moved = await asAcademy(
    () => academyPromoteStore.promote(academyId, ids, reason),
    'promote students',
  );
  // #99 (AD-20): each family hears in-app, with the certificate in the
  // Student app. A message that fails never undoes the promotion.
  await Promise.all(
    moved.map((s) =>
      sendMessage({
        channel: IN_APP,
        subject: `Moved up to ${levelName(s.toLevel)}`,
        text: `${s.name} has moved up to ${levelName(s.toLevel)}. The certificate is in the Student app.`,
        about: levelName(s.toLevel),
        trigger: 'promotion',
        academyId,
        studentId: s.id,
      }).catch(() => null),
    ),
  );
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

function studentFilter(raw) {
  if (raw === undefined || raw === '') return undefined;
  const n = Number(raw);
  if (!Number.isInteger(n) || n <= 0)
    throw new AppError(400, 'BAD_STUDENT', 'Choose a student.', 'studentId');
  return n;
}

export async function familyMessages(req, res) {
  const search = typeof req.query.search === 'string' ? req.query.search.trim().slice(0, 80) : '';
  const rows = await academyPromoteStore.familyMessages(academyOf(req), {
    search: search || undefined,
    triggers: search ? triggersMatching(search) : undefined,
    studentId: studentFilter(req.query.studentId),
  });
  res.json({
    data: rows.map((m) => ({
      id: Number(m.id),
      studentId: Number(m.student_id),
      studentName: m.student_name,
      trigger: m.trigger,
      triggerWords: wordsFor(TRIGGER_WORDS, m.trigger),
      channel: m.channel,
      channelWords: wordsFor(CHANNEL_WORDS, m.channel),
      recipient: m.recipient,
      about: m.about ?? null,
      status: m.status,
      // Why it wasn't sent (#116), so the app can say "Not sent: <reason>".
      error: m.status === 'failed' ? (m.error ?? null) : null,
      // Only an in-app message can be seen; the Student app sets it (#86).
      seenAt: m.seen_at ? new Date(m.seen_at).toISOString() : null,
      seenWords: m.channel === IN_APP ? SEEN_WORDS[m.seen_at ? 'seen' : 'not_seen'] : null,
      createdAt: new Date(m.created_at).toISOString(),
      sentAt: m.sent_at ? new Date(m.sent_at).toISOString() : null,
    })),
  });
}

const MAX_ANNOUNCEMENT = 500;

/**
 * Send one announcement (#129). In-app for now (AD-20), through the same
 * transport as every other message (D-73). A family whose copy fails still
 * leaves the others sent; the reply says how many went.
 */
export async function sendAnnouncement(req, res) {
  const academyId = academyOf(req);
  const b = req.body ?? {};
  const text = typeof b.text === 'string' ? b.text.trim() : '';
  if (!text) throw new AppError(400, 'REQUIRED', 'Write the announcement.', 'text');
  if (text.length > MAX_ANNOUNCEMENT)
    throw new AppError(400, 'TOO_LONG', `Keep it under ${MAX_ANNOUNCEMENT} characters.`, 'text');
  const level = b.level === null ? undefined : levelFilter(b.level);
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
  const results = await Promise.all(
    audience.map((s) =>
      sendMessage({
        channel: IN_APP,
        subject: 'Announcement',
        text,
        about,
        trigger: 'announcement',
        academyId,
        studentId: Number(s.id),
      }).catch(() => ({ status: 'failed' })),
    ),
  );
  res.status(201).json({ sent: results.filter((r) => r.status === 'sent').length, about });
}
