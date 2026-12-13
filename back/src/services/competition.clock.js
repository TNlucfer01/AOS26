// AOS26: Competition clock (#14, #15, #16, #17).
// One idempotent function `tickCompetitions(now)` brings every competition up to date:
//   1. First slot opens: close registration, delete unpaid, lock levels, draw 1 paper per paid student -> exam_live
//   2. Past attempt deadline: auto-submit started attempts
//   3. Last slot ends: mark attempts, rank per level across all slots -> marked
//   4. Results release time reached: -> results_released

import { inTransaction, query } from '../config/db.js';
import { dateToIstDayHour, formatExamDetailsMessage, rankLevelAttempts } from './competition.rules.js';
import { sendMessage } from './messaging.service.js';

let running = false;

export async function sendCompetitionExamDetails(comp, reg) {
  const { day } = dateToIstDayHour(comp.exam_opens_at);
  const msg = formatExamDetailsMessage({
    studentName: reg.student_name,
    competitionName: comp.name,
    examDay: day,
    slot: reg.slot,
  });
  const periodKey = `comp:${comp.id}:reg:${reg.id}`;
  const tasks = [];
  if (reg.student_email) {
    tasks.push(
      sendMessage({
        channel: 'email',
        to: reg.student_email,
        subject: msg.subject,
        text: msg.text,
        trigger: 'competition_exam_details',
        academyId: Number(reg.academy_id),
        studentId: Number(reg.student_id),
        periodKey: `${periodKey}:email`,
      }),
    );
  }
  const wa = reg.student_whatsapp ?? reg.parent_phone;
  if (wa) {
    tasks.push(
      sendMessage({
        channel: 'whatsapp',
        to: wa,
        text: msg.text,
        trigger: 'competition_exam_details',
        academyId: Number(reg.academy_id),
        studentId: Number(reg.student_id),
        periodKey: `${periodKey}:whatsapp`,
      }),
    );
  }
  return Promise.all(tasks);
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

    // 2. Lock each paid student's current level at close time (D-60).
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

    await client.query(
      `UPDATE competitions
          SET status = 'exam_live', registration_closed_at = coalesce(registration_closed_at, $2)
        WHERE id = $1`,
      [compId, now],
    );
  });
  await cancelRazorpayLinks(linkIds);
}

async function autoSubmitExpiredAttempts(now) {
  await query(
    `UPDATE competition_attempts ca
        SET status = 'auto_submitted',
            submitted_at = LEAST(
              ca.started_at + make_interval(mins => c.time_limit_minutes),
              ((date_trunc('day', c.exam_opens_at AT TIME ZONE 'Asia/Kolkata')
                + make_interval(hours => r.slot + 1)) AT TIME ZONE 'Asia/Kolkata')
            ),
            time_taken_seconds = GREATEST(
              0,
              floor(extract(epoch FROM (
                LEAST(
                  ca.started_at + make_interval(mins => c.time_limit_minutes),
                  ((date_trunc('day', c.exam_opens_at AT TIME ZONE 'Asia/Kolkata')
                    + make_interval(hours => r.slot + 1)) AT TIME ZONE 'Asia/Kolkata')
                ) - ca.started_at
              )))::int
            )
       FROM registrations r
       JOIN competitions c ON c.id = r.competition_id
      WHERE ca.registration_id = r.id
        AND ca.status = 'started'
        AND LEAST(
              ca.started_at + make_interval(mins => c.time_limit_minutes),
              ((date_trunc('day', c.exam_opens_at AT TIME ZONE 'Asia/Kolkata')
                + make_interval(hours => r.slot + 1)) AT TIME ZONE 'Asia/Kolkata')
            ) <= $1`,
    [now],
  );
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

export async function tickCompetitions(now = new Date()) {
  const { rows: toClose } = await query(
    `SELECT id FROM competitions WHERE status = 'registration_open' AND exam_opens_at <= $1`,
    [now],
  );
  for (const c of toClose) await closeRegistrationFor(c.id, now);

  await autoSubmitExpiredAttempts(now);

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
    tickCompetitionsSafely().catch((err) => console.error('Competition clock error:', err.message));
  const timer = setInterval(run, 60_000);
  timer.unref?.();
  return timer;
}
