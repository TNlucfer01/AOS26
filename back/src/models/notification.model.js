// AOS26: the message log (notification_logs). Every email, WhatsApp or
// in-app message the system sends gets a row: what it was (trigger), who it went to
// (recipient: the email address or WhatsApp number), its subject (email
// only), the student it was about (if any) and whether it went out. The
// academy page's "Emails and history" tab and the student page read it.

import { query } from '../config/db.js';
import { listFilter } from '../utils/listFilter.js';
import { CHANNEL_WORDS, TRIGGER_WORDS, wordsFor } from '../services/words.js';

// The Academy app's Messages sent list shows the newest rows only.
const FAMILY_LOG_ROWS = 200;

const LIST_SQL = `
  SELECT n.id, n.academy_id, n.student_id, s.name AS student_name, n.trigger, n.channel,
         n.recipient, n.subject, n.status, n.error, n.tries, n.created_at, n.sent_at, n.body
    FROM notification_logs n
    LEFT JOIN students s ON s.id = n.student_id`;

export const notificationStore = {
  /**
   * Writes a row before sending, so a crash mid-send still leaves a trace.
   * entry = { academyId, studentId?, trigger, channel, recipient, subject?,
   *           periodKey?, body?, whatsappTemplate?, about? }
   * about is what the message is about (e.g. the assessment name), for search.
   * body is the message text, saved only when it holds no password, so a
   * failed message can be sent again.
   * Returns the new row's id, or null when a row with the same periodKey
   * already exists (an automatic reminder that was already sent).
   */
  async start(entry) {
    const { rows } = await query(
      `INSERT INTO notification_logs
              (academy_id, student_id, trigger, channel, recipient, subject, period_key, body,
               whatsapp_template, about)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       ON CONFLICT DO NOTHING
       RETURNING id`,
      [
        entry.academyId ?? null,
        entry.studentId ?? null,
        entry.trigger,
        entry.channel,
        entry.recipient,
        entry.subject ?? null,
        entry.periodKey ?? null,
        entry.body ?? null,
        entry.whatsappTemplate ? JSON.stringify(entry.whatsappTemplate) : null,
        entry.about ?? null,
      ],
    );
    return rows[0]?.id ?? null;
  },

  /** Marks a send as done: status 'sent' or 'failed', with the error if any. */
  async finish(id, { status, error = null }) {
    await query(
      `UPDATE notification_logs
          SET status = $2, error = $3, tries = tries + 1,
              sent_at = CASE WHEN $2 = 'sent' THEN now() ELSE sent_at END
        WHERE id = $1`,
      [id, status, error],
    );
  },

  /**
   * Rows still "sending" after 2 minutes: the server stopped before it could
   * finish them (every deploy restarts it). They become failed, so they are in the
   * lists again and can be tried again. `busy` are the ones being sent right now.
   */
  async failStuck(busy) {
    const { rows } = await query(
      `UPDATE notification_logs
          SET status = 'failed', error = 'The server stopped before this was sent.', tries = tries + 1
        WHERE status = 'sending' AND created_at < now() - interval '2 minutes' AND id <> ALL($1::bigint[])
        RETURNING id, channel, created_at`,
      [busy],
    );
    return rows;
  },

  /** Takes back a row from start(): there was nobody to send it to. */
  async remove(id) {
    await query('DELETE FROM notification_logs WHERE id = $1', [id]);
  },

  /** One message with everything needed to send it again. */
  async findById(id) {
    return (await query('SELECT * FROM notification_logs WHERE id = $1', [id])).rows[0];
  },

  /**
   * Marks a failed message as "sending" again. Returns false if it isn't
   * failed any more (for example two Resend presses at once).
   */
  async startAgain(id, recipient) {
    const { rowCount } = await query(
      `UPDATE notification_logs
          SET status = 'sending', error = NULL, recipient = COALESCE($2, recipient)
        WHERE id = $1 AND status = 'failed'`,
      [id, recipient ?? null],
    );
    return rowCount === 1;
  },

  /**
   * Failed automatic messages from the last 2 days that have had fewer than
   * 3 tries. The reminder check tries them again (D-34: 3 tries), only on these
   * channels: a try on one that isn't set up would be wasted.
   */
  async listToRetry(channels) {
    return (
      await query(
        `SELECT id FROM notification_logs
          WHERE status = 'failed' AND tries < 3 AND body IS NOT NULL
            AND trigger IN ('usage_80', 'usage_100', 'days_7', 'days_3', 'days_1', 'expired',
                            'competition_results')
            AND created_at >= now() - interval '2 days' AND channel = ANY($1)
          ORDER BY id`,
        [channels],
      )
    ).rows.map((r) => Number(r.id));
  },

  /**
   * Messages of the last `days` days that didn't arrive, newest first, with the
   * academy's name (the Dashboard's card, D-94). One sent again since is not here:
   * Resend changes the same row.
   */
  async listFailed(days) {
    const { rows } = await query(
      `SELECT x.*, a.name AS academy_name FROM (${LIST_SQL}) x
         LEFT JOIN academies a ON a.id = x.academy_id
        WHERE x.status = 'failed' AND x.created_at >= now() - make_interval(days => $1)
        ORDER BY x.created_at DESC, x.id DESC
        LIMIT 200`,
      [days],
    );
    return rows;
  },

  /** Everything sent to an academy or its students, newest first. */
  async listForAcademy(academyId) {
    return (
      await query(`${LIST_SQL} WHERE n.academy_id = $1 ORDER BY n.created_at DESC, n.id DESC`, [academyId])
    ).rows;
  },

  /**
   * Messages sent to this academy's families (rows that name a student),
   * newest first. An in-app row (#98) carries its inbox entry's seen_at.
   * f = { search?, triggers?: string[], studentId? }
   * search matches the student's name or what the message was about (the
   * test name); triggers are the codes whose words match the search, worked
   * out by the controller from the same words the rows show.
   */
  async familyMessages(academyId, f = {}) {
    const filter = listFilter();
    filter.is('n.academy_id', academyId);
    filter.is('n.student_id', f.studentId);
    if (f.search) {
      const triggers = filter.place(f.triggers ?? []);
      filter.search(f.search, ['s.name', 'n.about'], `n.trigger = ANY(${triggers}::text[])`);
    }
    const { rows } = await query(
      `SELECT n.id, n.student_id, s.name AS student_name, n.trigger, n.channel, n.recipient,
              n.about, n.status, n.error, n.created_at, n.sent_at, i.seen_at, n.subject, n.body
         FROM notification_logs n
         JOIN students s ON s.id = n.student_id AND s.academy_id = n.academy_id
         LEFT JOIN inbox_entries i ON i.notification_log_id = n.id
        ${filter.where()}
        ORDER BY n.created_at DESC, n.id DESC
        LIMIT ${FAMILY_LOG_ROWS}`,
      filter.params,
    );
    return rows;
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
    triggerWords: wordsFor(TRIGGER_WORDS, row.trigger),
    channel: row.channel, // email | whatsapp | in_app
    channelWords: wordsFor(CHANNEL_WORDS, row.channel),
    recipient: row.recipient,
    subject: row.subject,
    // null when it wasn't kept: a login (it holds a password) or a phone alert.
    text: row.body ?? null,
    status: row.status, // sending | sent | failed
    // Can the owner press Resend? Only a failed message whose text was kept
    // (never a login: its password isn't stored).
    canResend: row.status === 'failed' && row.body != null,
    error: row.error,
    createdAt: row.created_at,
    sentAt: row.sent_at,
  };
}
