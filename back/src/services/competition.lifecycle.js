// AOS26: the life of a Competition (card 10). Every move from one status to the
// next is here and nowhere else:
//
//   draft -> registration_open   the Owner opens registration (openRegistration)
//   -> exam_live                 the first Slot opens: unpaid entries go, Levels are
//                                locked, one Paper is drawn per paid student
//   -> marked                    the last Slot ends: attempts are marked and ranked
//   -> results_released          the Owner releases them now (setRelease), or the
//                                time the Owner set has come
//
// The moves that follow the clock are made by tickCompetitions(now): safe to call
// again and again, it only does what is due. The timer calls it every minute, and
// every Competition route calls it first (routes/competitions.routes.js), so
// nobody sees a Competition that is behind.

import { inTransaction, query } from '../config/db.js';
import { competitionStore, lockCompetition } from '../models/competition.model.js';
import { releaseRegistrationPayments } from '../models/competitionPayment.model.js';
import { cancelRazorpayLinks } from '../models/payment.model.js';
import { questionBank } from '../models/questionBank.model.js';
import { autoSubmitExpired } from './competition.attempt.js';
import { sendResultAlerts, sendResultMessages, sendUnpaidAlerts } from './competition.messages.js';
import { rankLevelAttempts } from './competition.rules.js';
import { assertCompetitionCan } from './competition.standing.js';
import { sendExamReminders } from './family.reminders.js';

/**
 * Draft -> registration open, only if the exam is still ahead and every
 * level has enough questions (D-59). The check and the change happen under
 * the bank lock, so a count change or a question delete can't slip between.
 */
export async function openRegistration(id, now = new Date()) {
  await inTransaction(async (client) => {
    await questionBank.lock(client);
    const comp = await lockCompetition(client, id);
    assertCompetitionCan(comp, 'openRegistration', now);
    await questionBank.assertEnough(client, comp.question_count);
    await client.query(`UPDATE competitions SET status = 'registration_open' WHERE id = $1`, [id]);
  });
  return competitionStore.findById(id);
}

/** Results go out now (at = 'now') or at the time the Owner set. */
export async function setRelease(id, at, now = new Date()) {
  await inTransaction(async (client) => {
    assertCompetitionCan(await lockCompetition(client, id), 'releaseResults', now);
    if (at === 'now') {
      await client.query(
        `UPDATE competitions
            SET status = 'results_released', results_release_at = $2, results_released_at = $2
          WHERE id = $1`,
        [id, now],
      );
    } else {
      await client.query(`UPDATE competitions SET results_release_at = $2 WHERE id = $1`, [id, at]);
    }
  });
  return competitionStore.findById(id);
}

let running = false;

/** The first Slot opens: registration closes and the Papers are drawn. */
async function closeRegistrationFor(compId, now) {
  const linkIds = await inTransaction(
    async (client) => {
      const { rows } = await client.query(
        `SELECT * FROM competitions WHERE id = $1 AND status = 'registration_open' FOR UPDATE`,
        [compId],
      );
      const comp = rows[0];
      if (!comp || new Date(comp.exam_opens_at) > now) return [];

      // 1. Delete unpaid registrations with no message (D-53, D-56). Their
      //    waiting payments and Razorpay links are cancelled too (decision Q5).
      const unpaid = await client.query(
        `SELECT id FROM registrations WHERE competition_id = $1 AND NOT paid`,
        [compId],
      );
      const links = await releaseRegistrationPayments(
        client,
        unpaid.rows.map((r) => r.id),
        'Registration closed before this was paid.',
      );
      await client.query(`DELETE FROM registrations WHERE competition_id = $1 AND NOT paid`, [compId]);

      // 2. Lock each paid student's current level at close time (D-60). Until now
      //    readers follow the student's own Level (REGISTRATION_LEVEL_SQL).
      await client.query(
        `UPDATE registrations r
          SET level = s.level
         FROM students s
        WHERE r.student_id = s.id AND r.competition_id = $1 AND r.paid`,
        [compId],
      );

      // 3. Draw one random paper per paid registration (D-67, D-68).
      const { rows: regs } = await client.query(
        `SELECT id, level FROM registrations WHERE competition_id = $1 AND paid ORDER BY id`,
        [compId],
      );
      for (const reg of regs) {
        await client.query(
          `INSERT INTO competition_papers
           (competition_id, registration_id, level, position, type, numbers, answer, copied_from_question_id)
         SELECT $1, $2, $3, row_number() OVER ()::smallint, q.type, q.numbers, q.answer, q.id
           FROM (
             SELECT id, type, numbers, answer
               FROM questions
              WHERE level = $3
              ORDER BY random()
              LIMIT $4
           ) q
         ON CONFLICT DO NOTHING`,
          [compId, reg.id, reg.level, comp.question_count],
        );
      }

      // Safety net (D-79): the bank guard should make this impossible, but if a
      // level ran short anyway, the papers go out as drawn and are marked out of
      // their own length. The competition page shows how many papers are short.
      const { rows: short } = await client.query(
        `SELECT r.level, count(p.id)::int AS drawn
         FROM registrations r
         LEFT JOIN competition_papers p ON p.registration_id = r.id
        WHERE r.competition_id = $1 AND r.paid
        GROUP BY r.id, r.level
       HAVING count(p.id) < $2`,
        [compId, comp.question_count],
      );
      if (short.length > 0) {
        console.warn(
          `[competition ${compId}] ${short.length} paper(s) drawn short of ${comp.question_count} questions`,
        );
      }

      await client.query(
        `UPDATE competitions
          SET status = 'exam_live', registration_closed_at = coalesce(registration_closed_at, $2)
        WHERE id = $1`,
        [compId, now],
      );
      return links;
    },
    { again: true },
  );
  await cancelRazorpayLinks(linkIds);
}

/** The last Slot ends: every attempt is marked and ranked within its Level. */
async function markAndRankCompetition(compId, now) {
  await inTransaction(async (client) => {
    const { rows } = await client.query(
      `SELECT * FROM competitions WHERE id = $1 AND status = 'exam_live' FOR UPDATE`,
      [compId],
    );
    const comp = rows[0];
    if (!comp || new Date(comp.exam_closes_at) > now) return;

    // Score every submitted/auto_submitted attempt.
    const { rows: attempts } = await client.query(
      `SELECT ca.id, r.level, ca.time_taken_seconds,
              (SELECT count(*)::int FROM competition_answers ans
                WHERE ans.competition_attempt_id = ca.id AND ans.is_correct = true) AS score
         FROM competition_attempts ca
         JOIN registrations r ON r.id = ca.registration_id
        WHERE r.competition_id = $1 AND ca.status IN ('submitted', 'auto_submitted')`,
      [compId],
    );

    const byLevel = new Map();
    for (const a of attempts) {
      const list = byLevel.get(a.level) ?? [];
      list.push({ id: a.id, score: a.score, timeTakenSeconds: a.time_taken_seconds ?? 0 });
      byLevel.set(a.level, list);
    }

    for (const list of byLevel.values()) {
      const ranks = rankLevelAttempts(list);
      for (const item of list) {
        await client.query(
          `UPDATE competition_attempts
              SET status = 'marked', score = $2, rank_in_level = $3
            WHERE id = $1`,
          [item.id, item.score, ranks.get(item.id)],
        );
      }
    }

    await client.query(
      `UPDATE competitions
          SET status = 'marked', marked_at = coalesce(marked_at, $2)
        WHERE id = $1`,
      [compId, now],
    );
  });
}

/** The release time the Owner set has come. */
async function releaseDueResults(now) {
  await query(
    `UPDATE competitions
        SET status = 'results_released', results_released_at = coalesce(results_released_at, $1)
      WHERE status = 'marked'
        AND results_release_at IS NOT NULL
        AND results_release_at <= $1`,
    [now],
  );
}

/** Brings every Competition up to date: only what is due at `now` happens. */
export async function tickCompetitions(now = new Date()) {
  const { rows: toClose } = await query(
    `SELECT id FROM competitions WHERE status = 'registration_open' AND exam_opens_at <= $1`,
    [now],
  );
  for (const c of toClose) await closeRegistrationFor(c.id, now);

  await autoSubmitExpired(now);

  const { rows: toMark } = await query(
    `SELECT id FROM competitions WHERE status = 'exam_live' AND exam_closes_at <= $1`,
    [now],
  );
  for (const c of toMark) await markAndRankCompetition(c.id, now);

  await releaseDueResults(now);
}

export async function tickCompetitionsSafely(now = new Date()) {
  if (running) return { busy: true };
  running = true;
  try {
    await tickCompetitions(now);
    return { ok: true };
  } finally {
    running = false;
  }
}

export function startCompetitionTimer() {
  const run = () =>
    tickCompetitionsSafely()
      .catch((err) => console.error('Competition clock error:', err.message))
      // Also when the clock failed: other results may be out already.
      .then(sendResultMessages)
      .catch((err) => console.error('Result messages error:', err.message))
      .then(sendResultAlerts)
      .catch((err) => console.error('Result alerts error:', err.message))
      .then(() => sendUnpaidAlerts())
      .catch((err) => console.error('Unpaid entries alerts error:', err.message))
      .then(() => sendExamReminders())
      .catch((err) => console.error('Exam reminders error:', err.message));
  const timer = setInterval(run, 60_000);
  timer.unref?.();
  return timer;
}
