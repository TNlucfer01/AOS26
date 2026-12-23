// AOS26: the family's inbox in the Student app (Academy app #98, AD-20).
// Each in-app message gets one inbox entry, linked to its row in the
// message log (notification_logs), so the log stays the one record of what
// was sent. seen_at stays empty until the Student app opens it (student app #18).
// device_tokens holds each phone's Firebase Cloud Messaging token, kept with
// the Student login; the Student app registers them (student app #20).

import { query } from '../config/db.js';

// The student's Attempt or Competition a message is about. The message log has
// no column for it, but its once-only key does: "assessment_sent:<assessment>:..."
// and "comp:<competition>:..." (familyMessageKey). Compared as text, so an odd
// key never breaks the list.
const LIST_SQL = `
  SELECT n.id, n.trigger, n.subject, n.body, i.created_at, i.seen_at, at.id AS test_id, r.competition_id
    FROM inbox_entries i
    JOIN notification_logs n ON n.id = i.notification_log_id
    LEFT JOIN attempts at
      ON at.student_id = i.student_id
     AND n.trigger IN ('assessment_sent', 'assessment_reminder')
     AND at.assessment_id::text = split_part(n.period_key, ':', 2)
    LEFT JOIN registrations r
      ON r.student_id = i.student_id AND r.paid
     AND n.trigger IN ('competition_exam_details', 'competition_results')
     AND r.competition_id::text = split_part(n.period_key, ':', 2)
   WHERE i.student_id = $1
   ORDER BY i.created_at DESC, i.id DESC
   LIMIT 100`;

export const inboxStore = {
  /** The student's newest messages. A message's id is its message-log id. */
  async listForStudent(studentId) {
    return (await query(LIST_SQL, [studentId])).rows;
  },

  /** Opened in the Student app. Keeps the first time. False when it isn't theirs. */
  async markSeen(studentId, logId) {
    const { rowCount } = await query(
      `UPDATE inbox_entries SET seen_at = COALESCE(seen_at, now())
        WHERE student_id = $1 AND notification_log_id = $2`,
      [studentId, logId],
    );
    return rowCount === 1;
  },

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

  /**
   * The FCM device tokens of this student's phones. A new login logs out every
   * phone that used the old one, so a phone counts again once it registers after it.
   */
  async deviceTokens(studentId) {
    const { rows } = await query(
      `SELECT d.token FROM device_tokens d JOIN students s ON s.id = d.student_id
        WHERE d.student_id = $1 AND d.updated_at >= s.password_changed_at
        ORDER BY d.id`,
      [studentId],
    );
    return rows.map((r) => r.token);
  },

  /** This phone gets the student's alerts now, and no other student's. */
  async addDeviceToken(studentId, token) {
    await query(
      `INSERT INTO device_tokens (student_id, token) VALUES ($1, $2)
       ON CONFLICT (token) DO UPDATE SET student_id = EXCLUDED.student_id, updated_at = now()`,
      [studentId, token],
    );
  },

  /** Forgets phones that no longer exist. */
  async removeDeviceTokens(tokens) {
    await query('DELETE FROM device_tokens WHERE token = ANY($1)', [tokens]);
  },
};
