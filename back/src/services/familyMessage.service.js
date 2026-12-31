// AOS26: Family messages, the In-app Reminders to a student's family (#98,
// #99, AD-20): Assessment sent and Remind, Promotion, and a competition's exam
// details. They go only in-app, to the family's inbox in the Student app;
// only the Student login still goes by email or WhatsApp.
//
// This module owns the rules every caller used to write for itself:
//  - saved before it is sent, with the change it is about (queueFamilyMessages);
//  - the pace: a few at a time, however many families there are;
//  - the once-only key (periodKey), so a message is sent once per key;
//  - never failing: a message that can't go is in the message log for the
//    owner, and never undoes the step that sent it;
//  - the one row shape of the app's Messages sent list.

import { IN_APP_RECIPIENT } from './inApp.service.js';
import { IN_APP, sendSaved } from './messaging.service.js';
import { messageOut, notificationStore } from '../models/notification.model.js';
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
 * A family message as the message log keeps it.
 * m = { trigger, academyId, studentId, subject, text, about?, assessmentId?, competitionId?, once? }
 */
const entryOf = ({ text, once, ...m }) => ({
  ...m,
  channel: IN_APP,
  recipient: IN_APP_RECIPIENT,
  body: text,
  periodKey: familyMessageKey(once),
});

/**
 * Sends family messages (see entryOf), a few at a time. One whose once-only key is in
 * the log already is skipped. Never throws. Returns { sent, failed }.
 */
export async function sendFamilyMessages(messages) {
  if (!messages.length) return { sent: 0, failed: 0 };
  let rows;
  try {
    rows = await notificationStore.startAll(messages.map(entryOf));
  } catch (err) {
    // Without its row a message can't reach the inbox.
    console.error('Family messages failed:', err.message);
    return { sent: 0, failed: messages.length };
  }
  return sendSaved(rows);
}

/**
 * The same for messages about a change that is being saved: their rows are saved with
 * it, inside its transaction, so a server that stops right after can't lose them.
 * Returns `tell`: call it once the transaction is saved, and they go. It returns
 * { sent, failed } and never throws.
 */
export async function queueFamilyMessages(client, messages) {
  if (!messages.length) return async () => ({ sent: 0, failed: 0 });
  // The savepoint: messages that can't be saved never undo the change itself.
  await client.query('SAVEPOINT family_messages');
  try {
    const rows = await notificationStore.startAll(messages.map(entryOf), client);
    await client.query('RELEASE SAVEPOINT family_messages');
    return () => sendSaved(rows);
  } catch (err) {
    console.error('Saving family messages failed:', err.message);
    await client.query('ROLLBACK TO SAVEPOINT family_messages');
    return () => sendFamilyMessages(messages);
  }
}

function iso(value) {
  return value ? new Date(value).toISOString() : null;
}

/**
 * One row of the Academy app's Messages sent list: the message log's own
 * row (messageOut), plus what it was about and
 * whether they have seen it. The owner's Resend is not offered here.
 */
export function familyMessageOut(row) {
  const { canResend: _ownerOnly, ...base } = messageOut(row);
  return {
    ...base,
    studentId: Number(row.student_id),
    // The same for every family one send went to.
    sendId: Number(row.send_id ?? row.id),
    about: row.about ?? null,
    subject: row.subject ?? null,
    // Why it wasn't sent (#116), so the app can say "Not sent: <reason>".
    error: row.status === 'failed' ? (row.error ?? null) : null,
    // Only an in-app message can be seen; the Student app sets it (#86).
    seenAt: iso(row.seen_at),
    seenWords: row.channel === IN_APP ? SEEN_WORDS[row.seen_at ? 'seen' : 'not_seen'] : null,
    createdAt: iso(row.created_at),
    sentAt: iso(row.sent_at),
  };
}
