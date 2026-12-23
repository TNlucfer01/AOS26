// AOS26: Family messages, the In-app Reminders to a student's family (#98,
// #99, AD-20): Assessment sent and Remind, Promotion, and a competition's exam
// details. They go only in-app, to the family's inbox in the Student app;
// only the Student login still goes by email or WhatsApp.
//
// This module owns the three rules every caller used to write for itself:
//  - the once-only key (periodKey), so a message is sent once per key;
//  - never failing: a message that can't go is in the message log for the
//    owner, and never undoes the step that sent it;
//  - the one row shape of the app's Messages sent list.

import { IN_APP, sendMessage } from './messaging.service.js';
import { messageOut } from '../models/notification.model.js';
import { SEEN_WORDS } from './words.js';

/**
 * The once-only key: the parts that make this message one of a kind, then
 * the channel, e.g. ['assessment_sent', 12, 34] -> "assessment_sent:12:34:in_app".
 * No parts means no key: the message is sent each time it is asked for.
 */
export function familyMessageKey(once) {
  return once?.length ? `${once.join(':')}:${IN_APP}` : null;
}

/**
 * Sends one family message in-app and logs it. Never throws.
 * m = { trigger, academyId, studentId, subject, text, about?, once? }
 * Returns { status: 'sent' | 'failed' | 'skipped', error? }.
 */
export async function sendFamilyMessage({ trigger, academyId, studentId, subject, text, about, once }) {
  try {
    return await sendMessage({
      channel: IN_APP,
      trigger,
      academyId: Number(academyId),
      studentId: Number(studentId),
      subject,
      text,
      about: about ?? null,
      periodKey: familyMessageKey(once),
    });
  } catch (err) {
    console.error('Family message failed:', err.message);
    return { status: 'failed', error: err.message };
  }
}

/** Sends many family messages at once. Never throws. Returns { sent, failed }. */
export async function sendFamilyMessages(messages) {
  const results = await Promise.all(messages.map(sendFamilyMessage));
  return {
    sent: results.filter((r) => r.status === 'sent').length,
    failed: results.filter((r) => r.status === 'failed').length,
  };
}

function iso(value) {
  return value ? new Date(value).toISOString() : null;
}

/**
 * One row of the Academy app's Messages sent list: the message log's own
 * row (messageOut), plus what the family got (about, subject, text) and
 * whether they have seen it. The owner's Resend is not offered here.
 */
export function familyMessageOut(row) {
  const { canResend: _ownerOnly, ...base } = messageOut(row);
  return {
    ...base,
    studentId: Number(row.student_id),
    about: row.about ?? null,
    // The message as the family got it, for the detail view. A login's
    // text isn't kept (its password is never stored), so it is null.
    subject: row.subject ?? null,
    text: row.body ?? null,
    // Why it wasn't sent (#116), so the app can say "Not sent: <reason>".
    error: row.status === 'failed' ? (row.error ?? null) : null,
    // Only an in-app message can be seen; the Student app sets it (#86).
    seenAt: iso(row.seen_at),
    seenWords: row.channel === IN_APP ? SEEN_WORDS[row.seen_at ? 'seen' : 'not_seen'] : null,
    createdAt: iso(row.created_at),
    sentAt: iso(row.sent_at),
  };
}
