// AOS26: the message log (notification_logs). Every email or WhatsApp
// message the system sends gets a row: what it was (trigger), who it went to
// (recipient: the email address or WhatsApp number), its subject (email
// only), the student it was about (if any) and whether it went out. The
// academy page's "Emails and history" tab and the student page read it.

import { query } from '../config/db.js';

const LIST_SQL = `
  SELECT n.id, n.academy_id, n.student_id, s.name AS student_name, n.trigger, n.channel,
         n.recipient, n.subject, n.status, n.error, n.tries, n.created_at, n.sent_at
    FROM notification_logs n
    LEFT JOIN students s ON s.id = n.student_id`;

export const notificationStore = {
  /**
   * Writes a row before sending, so a crash mid-send still leaves a trace.
   * entry = { academyId, studentId?, trigger, channel, recipient, subject?, periodKey? }
   * Returns the new row's id.
   */
  async start(entry) {
    const { rows } = await query(
      `INSERT INTO notification_logs (academy_id, student_id, trigger, channel, recipient, subject, period_key)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING id`,
      [
        entry.academyId ?? null,
        entry.studentId ?? null,
        entry.trigger,
        entry.channel,
        entry.recipient,
        entry.subject ?? null,
        entry.periodKey ?? null,
      ],
    );
    return rows[0].id;
  },

  /** Marks a send as done: status 'sent' or 'failed', with the error if any. */
  async finish(id, { status, error = null }) {
    await query(
      `UPDATE notification_logs
          SET status = $2, error = $3, tries = least(tries + 1, 3),
              sent_at = CASE WHEN $2 = 'sent' THEN now() ELSE sent_at END
        WHERE id = $1`,
      [id, status, error],
    );
  },

  /** Everything sent to an academy or its students, newest first. */
  async listForAcademy(academyId) {
    return (
      await query(`${LIST_SQL} WHERE n.academy_id = $1 ORDER BY n.created_at DESC, n.id DESC`, [academyId])
    ).rows;
  },

  async listForStudent(studentId) {
    return (
      await query(`${LIST_SQL} WHERE n.student_id = $1 ORDER BY n.created_at DESC, n.id DESC`, [studentId])
    ).rows;
  },
};

export function messageOut(row) {
  return {
    id: Number(row.id),
    studentId: row.student_id === null ? null : Number(row.student_id),
    studentName: row.student_name ?? null,
    // login_details, usage_80, days_7, expired, ... (what the message was)
    trigger: row.trigger,
    channel: row.channel, // email | whatsapp
    recipient: row.recipient,
    subject: row.subject,
    status: row.status, // sending | sent | failed
    error: row.error,
    createdAt: row.created_at,
    sentAt: row.sent_at,
  };
}
