// AOS26: the family's inbox in the Student app (Academy app #98, AD-20).
// Each in-app message gets one inbox entry, linked to its row in the
// message log (notification_logs), so the log stays the one record of what
// was sent. seen_at stays empty until the Student app opens it (#86).
// device_tokens holds each phone's Firebase Cloud Messaging token, kept with
// the Student login; the Student app (#86) registers them.

import { query } from '../config/db.js';

export const inboxStore = {
  /**
   * Saves the inbox entry for one in-app message. Saving the same log row
   * twice (a resend) keeps the first entry.
   */
  async add({ logId, studentId, academyId }) {
    await query(
      `INSERT INTO inbox_entries (notification_log_id, student_id, academy_id)
       VALUES ($1, $2, $3)
       ON CONFLICT (notification_log_id) DO NOTHING`,
      [logId, studentId, academyId ?? null],
    );
  },

  /** The FCM device tokens of this student's phones (none until #86). */
  async deviceTokens(studentId) {
    const { rows } = await query(`SELECT token FROM device_tokens WHERE student_id = $1 ORDER BY id`, [
      studentId,
    ]);
    return rows.map((r) => r.token);
  },
};
