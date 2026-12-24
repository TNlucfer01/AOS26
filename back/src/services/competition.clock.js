// AOS26: Competition clock (#14, #15, #16, #17).
// One idempotent function `tickCompetitions(now)` brings every competition up to date:
//   1. First slot opens: close registration, delete unpaid, lock levels, draw 1 paper per paid student -> exam_live
//   2. Past attempt deadline: auto-submit started attempts
//   3. Last slot ends: mark attempts, rank per level across all slots -> marked
//   4. Results release time reached: -> results_released
// Then the timer tells the families that results are out (student app #26).

import { inTransaction, query } from '../config/db.js';
import { dateToIstDayHour } from '../utils/indiaTime.js';
import { formatExamDetailsMessage, formatResultsMessage, rankLevelAttempts } from './competition.rules.js';
import { sendFamilyMessage } from './familyMessage.service.js';
import { autoSubmitExpired } from './competition.attempt.js';

let running = false;

/**
 * Tells one family the exam day and Slot. The first message goes once per
 * registration; a `changed` one goes for every change, so its key has the time.
 * The key also says which competition the message is about.
 */
export async function sendCompetitionExamDetails(comp, reg, { changed = false } = {}) {
  const { day } = dateToIstDayHour(comp.exam_opens_at);
  const msg = formatExamDetailsMessage({
    studentName: reg.student_name,
    competitionName: comp.name,
    examDay: day,
    slot: reg.slot,
    changed,
  });
  // #99 (AD-20): every reminder to a family goes in-app, to the Student
  // app's inbox; only the Student login still goes by email and WhatsApp.
  return [
    await sendFamilyMessage({
      trigger: 'competition_exam_details',
      academyId: reg.academy_id,
      studentId: reg.student_id,
      subject: msg.subject,
      text: msg.text,
      about: comp.name,
      once: ['comp', comp.id, 'reg', reg.id, ...(changed ? [Date.now()] : [])],
    }),
  ];
}

async function closeRegistrationFor(compId, now) {
  // Loaded here, not at the top: that module imports this one.
  const { releaseRegistrationPayments } = await import('../models/competitionPayment.model.js');
  const { cancelRazorpayLinks } = await import('../models/payment.model.js');
  const linkIds = [];
  await inTransaction(async (client) => {
    const { rows } = await client.query(
      `SELECT * FROM competitions WHERE id = $1 AND status = 'registration_open' FOR UPDATE`,
      [compId],
    );
    const comp = rows[0];
    if (!comp || new Date(comp.exam_opens_at) > now) return;

    // 1. Delete unpaid registrations with no message (D-53, D-56). Their
    //    waiting payments and Razorpay links are cancelled too (decision Q5).
    const unpaid = await client.query(`SELECT id FROM registrations WHERE competition_id = $1 AND NOT paid`, [
      compId,
    ]);
    linkIds.push(
      ...(await releaseRegistrationPayments(
        client,
        unpaid.rows.map((r) => r.id),
        'Registration closed before this was paid.',
      )),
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
  });
  await cancelRazorpayLinks(linkIds);
}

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

/**
 * One "results are out" message per paid student, Absent ones too. Only the
 * timer sends them, so no request waits for it. Whoever is in the message log is
 * skipped, so nobody gets two; one that failed is tried again by the reminder
 * check (notificationStore.listToRetry).
 * Results older than a day stay quiet: they were out before this existed.
 */
export async function sendResultMessages() {
  const { rows } = await query(
    `SELECT c.id AS competition_id, c.name AS competition_name, r.id, r.academy_id, r.student_id,
            s.name AS student_name
       FROM competitions c
       JOIN registrations r ON r.competition_id = c.id AND r.paid
       JOIN students s ON s.id = r.student_id
      WHERE c.status = 'results_released'
        AND c.results_released_at > now() - interval '1 day'
        AND NOT EXISTS (SELECT 1 FROM notification_logs n
                         WHERE n.trigger = 'competition_results' AND n.student_id = r.student_id
                           AND n.period_key LIKE 'comp:' || c.id || ':results:%')
      ORDER BY r.id`,
  );
  // One after another: a big competition must not take every database connection.
  for (const r of rows) {
    const { subject, text } = formatResultsMessage({
      studentName: r.student_name,
      competitionName: r.competition_name,
    });
    await sendFamilyMessage({
      trigger: 'competition_results',
      academyId: r.academy_id,
      studentId: r.student_id,
      subject,
      text,
      about: r.competition_name,
      once: ['comp', r.competition_id, 'results', r.id],
    });
  }
}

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
      .catch((err) => console.error('Result messages error:', err.message));
  const timer = setInterval(run, 60_000);
  timer.unref?.();
  return timer;
}
