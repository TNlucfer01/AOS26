// AOS26: a pretend message log, for tests without a database.

import { notificationStore } from '../../models/notification.model.js';

/** Swaps the message log for a list. Returns it: every message logged, as the app gave it. */
export function pretendMessageLog() {
  const logged = [];
  Object.assign(notificationStore, {
    startAll: async (entries) =>
      entries.map((m) => ({
        id: logged.push(m),
        student_id: m.studentId ?? null,
        academy_id: m.academyId ?? null,
        channel: m.channel,
        recipient: m.recipient,
        subject: m.subject ?? null,
        body: m.body ?? null,
      })),
    finish: async () => {},
  });
  return logged;
}
