// AOS26: the message log (notification_logs). Every email or WhatsApp
// message the system sends gets a row: what it was (trigger), who it went to
// (recipient: the email address or WhatsApp number), its subject (email
// only) and whether it went out. The academy page's "Emails and history"
// tab reads it.

import { query } from '../config/db.js';

export const notificationStore = {
  /**
   * Writes a row before sending, so a crash mid-send still leaves a trace.
   * entry = { academyId, trigger, channel, recipient, subject?, periodKey? }
   * Returns the new row's id.
   */
  async start(entry) {
    const { rows } = await query(
      `INSERT INTO notification_logs (academy_id, trigger, channel, recipient, subject, period_key)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id`,
      [
        entry.academyId ?? null,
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
};
