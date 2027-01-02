// AOS26: the family reads its messages in the Student app (student app #18).
//
//   GET  /api/student/messages -> { messages: [{ id, kind, title, text, sentAt, seen, testId,
//        competitionId }] }
//        (newest first; the app counts the new ones itself)
//   POST /api/student/messages/:id/seen -> { ok }
//        (the message was opened, so the academy sees Seen)

import { studentOf } from '../middlewares/auth.js';
import { inboxStore } from '../models/inbox.model.js';
import { AppError } from '../utils/httpError.js';
import { idParam } from '../utils/validate.js';

// What the app draws each message as. It shows one it doesn't know as a plain
// message, so a new kind here doesn't break older apps.
const KINDS = {
  assessment_sent: 'test',
  assessment_reminder: 'reminder',
  answers_ready: 'answers',
  competition_exam_details: 'competition',
  competition_results: 'result',
  promotion: 'level',
};

// Messages sent before the Student app was there (student app #18) hold a web
// link that doesn't work and a certificate the app doesn't have.
const withoutOldWords = (text) =>
  text
    .replace(/Open it in the Student app: \S+\s*/, '')
    .replace(' The certificate is in the Student app.', '');

export async function listMessages(req, res) {
  const rows = await inboxStore.listForStudent(studentOf(req));
  res.json({
    messages: rows.map((r) => ({
      id: Number(r.id),
      kind: KINDS[r.trigger] ?? 'other',
      title: r.subject ?? '',
      text: withoutOldWords(r.body ?? ''),
      sentAt: r.created_at,
      seen: r.seen_at !== null,
      // What it is about; null when there is none, or not any more.
      testId: r.test_id === null ? null : Number(r.test_id),
      competitionId: r.competition_id === null ? null : Number(r.competition_id),
    })),
  });
}

export async function openMessage(req, res) {
  const found = await inboxStore.markSeen(studentOf(req), idParam(req.params.id, 'message'));
  if (!found) throw new AppError(404, 'NOT_FOUND', 'No such message.');
  res.json({ ok: true });
}
