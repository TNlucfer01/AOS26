// AOS26: the message log (notification_logs). Every email, WhatsApp or
// in-app message the system sends gets a row: what it was (trigger), who it went to
// (recipient: the email address or WhatsApp number), its subject (email
// only), the student it was about (if any) and whether it went out. The
// academy page's "Emails and history" tab and the student page read it.

import { query } from '../config/db.js';
import { listFilter } from '../utils/listFilter.js';
import { CHANNEL_WORDS, TRIGGER_WORDS, wordsFor } from '../services/words.js';

// The Academy app's Messages list comes in parts of about this many rows, and
// never cuts a send in two: its count of families would be wrong.
const FAMILY_LOG_ROWS = 500;
// One send writes all its rows at once, so the same words about the same thing
// after a longer pause are another send.
const SEND_PAUSE = '1 minute';

const LIST_SQL = `
  SELECT n.id, n.academy_id, n.student_id, s.name AS student_name, n.trigger, n.channel,
         n.recipient, n.subject, n.status, n.error, n.tries, n.created_at, n.sent_at, n.body
    FROM notification_logs n
    LEFT JOIN students s ON s.id = n.student_id`;

export const notificationStore = {
  /**
   * Writes a row before sending, so a crash mid-send still leaves a trace.
   * entry = { academyId, studentId?, trigger, channel, recipient, subject?,
   *           periodKey?, body?, whatsappTemplate?, about?, assessmentId?, competitionId? }
   * about is what the message is about (e.g. the assessment name), for search;
   * the two ids say which one. periodKey is only for "once": never read it for more.
   * body is the message text, saved only when it holds no password, so a
   * failed message can be sent again.
   * Returns the new row's id, or null when a row with the same periodKey
   * already exists (an automatic reminder that was already sent).
   */
  async start(entry) {
    return (await this.startAll([entry]))[0]?.id ?? null;
  },

  /**
   * start() for many messages in one statement. Returns the new rows, oldest first;
   * a message whose periodKey is there already has none. With `client` the rows are
   * saved together with the change they are about.
   */
  async startAll(entries, client = { query }) {
    const { rows } = await client.query(
      `INSERT INTO notification_logs
              (academy_id, student_id, trigger, channel, recipient, subject, period_key, body,
               whatsapp_template, about, assessment_id, competition_id)
       SELECT m."academyId", m."studentId", m.trigger, m.channel, m.recipient, m.subject, m."periodKey", m.body,
              m."whatsappTemplate", m.about, m."assessmentId", m."competitionId"
         FROM jsonb_to_recordset($1::jsonb) AS m(
              "academyId" bigint, "studentId" bigint, trigger text, channel text, recipient text, subject text,
              "periodKey" text, body text, "whatsappTemplate" jsonb, about text, "assessmentId" bigint,
              "competitionId" bigint)
        -- Students in id order, as pickStudents locks them: any other order could deadlock.
        ORDER BY m."academyId", m."studentId"
       ON CONFLICT DO NOTHING
       RETURNING *`,
      [JSON.stringify(entries)],
    );
    return rows.sort((a, b) => Number(a.id) - Number(b.id));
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
                            'competition_results', 'owner_morning')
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
   * Messages sent to this academy's families (rows that name a student), the
   * newest send first. An in-app row (#98) carries its inbox entry's seen_at,
   * every row its send_id: the same for all families one send went to.
   * f = { search?, searchTriggers?: string[], triggers?: string[], from?: 'YYYY-MM-DD', studentId?, olderThan? }
   * search matches the student's name or what the message was about (the
   * test name); searchTriggers are the codes whose words match the search, worked
   * out by the controller from the same words the rows show. from is a day in India.
   * Returns { rows, older }: older is what to ask as olderThan for the next part, or null.
   */
  async familyMessages(academyId, f = {}) {
    const filter = listFilter();
    filter.is('n.academy_id', academyId);
    filter.is('n.student_id', f.studentId);
    if (f.triggers) filter.add('n.trigger = ANY(?::text[])', f.triggers);
    if (f.from) filter.add(`(n.created_at AT TIME ZONE 'Asia/Kolkata')::date >= ?::date`, f.from);
    if (f.search) {
      const triggers = filter.place(f.searchTriggers ?? []);
      filter.search(f.search, ['s.name', 'n.about'], `n.trigger = ANY(${triggers}::text[])`);
    }
    const olderThan = filter.place(f.olderThan ?? null);
    const { rows } = await query(
      `WITH found AS (
         -- Two announcements to the same families differ only in their text (app #140).
         SELECT n.id, n.created_at, n.trigger,
                -- A login is about nobody else: each family's is a send of its own.
                CASE WHEN n.trigger = 'login_details' THEN '' ELSE trim(coalesce(n.about, n.subject, '')) END AS about,
                CASE WHEN n.trigger = 'announcement' THEN md5(coalesce(n.body, '')) END AS words
           FROM notification_logs n
           JOIN students s ON s.id = n.student_id AND s.academy_id = n.academy_id
          ${filter.where()}
       ), marked AS (
         SELECT id, trigger, about, words, created_at,
                (about = '' OR created_at - lag(created_at) OVER same > interval '${SEND_PAUSE}') IS NOT FALSE AS starts
           FROM found WINDOW same AS (PARTITION BY trigger, about, words ORDER BY created_at, id)
       ), numbered AS (
         SELECT *, count(*) FILTER (WHERE starts) OVER (PARTITION BY trigger, about, words ORDER BY created_at, id) AS nth
           FROM marked
       ), sends AS (
         SELECT id, min(id) OVER one AS send_id, max(id) OVER one AS last_id
           FROM numbered WINDOW one AS (PARTITION BY trigger, about, words, nth)
       ), counted AS (
         SELECT *, rank() OVER (ORDER BY last_id DESC) - 1 AS rows_before
           FROM sends WHERE ${olderThan}::bigint IS NULL OR last_id < ${olderThan}::bigint
       )
       SELECT n.id, n.student_id, s.name AS student_name, n.trigger, n.channel, n.recipient,
              n.about, n.status, n.error, n.created_at, n.sent_at, i.seen_at, n.subject, n.body,
              c.send_id, c.last_id,
              EXISTS (SELECT 1 FROM counted WHERE rows_before >= ${FAMILY_LOG_ROWS}) AS has_older
         FROM counted c
         JOIN notification_logs n ON n.id = c.id
         JOIN students s ON s.id = n.student_id
         LEFT JOIN inbox_entries i ON i.notification_log_id = n.id
        WHERE c.rows_before < ${FAMILY_LOG_ROWS}
        ORDER BY c.last_id DESC, n.id DESC`,
      filter.params,
    );
    return { rows, older: rows[0]?.has_older ? Number(rows.at(-1).last_id) : null };
  },

  /** The kinds of message (triggers) this academy's families have ever got, for the filter. */
  async familyMessageTriggers(academyId) {
    const { rows } = await query(
      `SELECT DISTINCT trigger FROM notification_logs WHERE academy_id = $1 AND student_id IS NOT NULL`,
      [academyId],
    );
    return rows.map((r) => r.trigger);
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
