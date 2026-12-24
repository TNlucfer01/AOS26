// AOS26: Competition attempt module (spec #55, ticket #56, D-71).
//
// One place owns a Student's sitting of their competition Paper:
//   start  -> only inside the Student's own Slot, one attempt per Registration
//   answer -> saved and marked until the deadline; empty is a Skip, and a given
//             answer stays (SD-5, SD-8). It counts by when it arrives (SD-6)
//   submit -> by the Student, or by the competition clock at the deadline
//   result -> the Student's own result once results are released
//   list   -> the Student's own Competitions, and what each one is waiting for
//
// The phone that opened the exam last holds it (SD-11); the others are refused.
//
// The deadline is the earlier of (start + time limit) and the Slot's end (D-66).
// It is written twice, side by side here: in JavaScript (computeAttemptDeadline)
// for one attempt, and as SQL (DEADLINE_SQL) for the clock's bulk auto-submit.
// Keep the two in step.
//
// `now` is passed in to every function, so tests can use a fake clock.

import { inTransaction, query } from '../config/db.js';
import { AppError } from '../utils/httpError.js';
import { dateToIstDayHour, istHourToDate } from '../utils/indiaTime.js';
import { requiredText, wholeNumber } from '../utils/validate.js';
import { isAnswer, isCorrectAnswer, levelName } from './question.rules.js';
import { computeAttemptDeadline, isAbsent } from './competition.rules.js';

/**
 * SQL for an attempt's deadline. Needs `ca` (competition_attempts),
 * `r` (registrations) and `c` (competitions) in the query. Same rule as
 * computeAttemptDeadline: the earlier of start + time limit and the Slot's end
 * (the exam day in India time, plus slot + 1 hours).
 */
export const DEADLINE_SQL = `LEAST(
  ca.started_at + make_interval(mins => c.time_limit_minutes),
  ((date_trunc('day', c.exam_opens_at AT TIME ZONE 'Asia/Kolkata')
    + make_interval(hours => r.slot + 1)) AT TIME ZONE 'Asia/Kolkata')
)`;

/** The Student's paid Registration in this competition, or 404. */
async function paidRegistration(competitionId, studentId) {
  const { rows } = await query(
    `SELECT r.*, c.status AS competition_status, c.exam_opens_at, c.time_limit_minutes, c.question_count
       FROM registrations r
       JOIN competitions c ON c.id = r.competition_id
      WHERE r.competition_id = $1 AND r.student_id = $2 AND r.paid = true`,
    [competitionId, studentId],
  );
  if (!rows[0]) throw new AppError(404, 'NOT_FOUND', 'No paid registration found.');
  return rows[0];
}

/** The Slot this Registration sits in, as two Dates. */
export function slotWindow(reg) {
  const { day } = dateToIstDayHour(reg.exam_opens_at);
  return { slotStart: istHourToDate(day, reg.slot), slotEnd: istHourToDate(day, reg.slot + 1) };
}

function deadlineFor(reg, attempt) {
  return computeAttemptDeadline({
    startedAt: attempt.started_at,
    timeLimitMinutes: reg.time_limit_minutes,
    slotEndAt: slotWindow(reg).slotEnd,
  });
}

/** The attempt, locked until the transaction ends, so an answer and a hand-in can't cross. */
async function lockAttempt(client, reg) {
  return (
    await client.query(`SELECT * FROM competition_attempts WHERE registration_id = $1 FOR UPDATE`, [reg.id])
  ).rows[0];
}

const phoneKeyOf = (body) => requiredText(body.phoneKey, 'phoneKey', { label: 'The phone key' });

function assertHolds(attempt, phoneKey) {
  if (attempt.phone_key !== phoneKey) {
    throw new AppError(409, 'TEST_MOVED', 'This exam moved to another phone.');
  }
}

const submitted = () => new AppError(409, 'SUBMITTED', 'Your exam is already submitted.');

/**
 * Starts (or picks up again) the Student's attempt and hands back the Paper.
 * Refused outside the Student's own Slot (NOT_YOUR_SLOT) and after a submit (SUBMITTED).
 * body = { phoneKey, takeOver? }: with takeOver false it only picks up an exam
 * this phone holds already (TEST_MOVED).
 */
export async function startAttempt({ competitionId, studentId, body = {}, now = new Date() }) {
  const phoneKey = phoneKeyOf(body);
  const reg = await paidRegistration(competitionId, studentId);
  const { slotStart, slotEnd } = slotWindow(reg);
  return inTransaction(async (client) => {
    const before = await lockAttempt(client, reg);
    // A submitted paper is final (FL-12): don't hand it back, even inside the slot.
    if (before && before.status !== 'started') throw submitted();
    if (reg.competition_status !== 'exam_live' || now < slotStart || now >= slotEnd) {
      throw new AppError(403, 'NOT_YOUR_SLOT', 'Your slot is not open now.');
    }
    if (before && body.takeOver === false) assertHolds(before, phoneKey);
    // ON CONFLICT: two quick taps on Start make one attempt, not an error.
    const attempt = (
      await client.query(
        `INSERT INTO competition_attempts (registration_id, status, started_at, phone_key)
         VALUES ($1, 'started', $2, $3)
         ON CONFLICT (registration_id) DO UPDATE SET phone_key = EXCLUDED.phone_key
         RETURNING *`,
        [reg.id, now, phoneKey],
      )
    ).rows[0];
    const deadline = deadlineFor(reg, attempt);
    // The clock hands it in at the next request.
    if (now >= deadline) throw submitted();

    const { rows: questions } = await client.query(
      `SELECT cp.id, cp.position, cp.type, cp.numbers, ans.answer_given,
              (ans.id IS NOT NULL AND ans.answer_given IS NULL) AS skipped
         FROM competition_papers cp
         LEFT JOIN competition_answers ans
           ON ans.competition_paper_id = cp.id AND ans.competition_attempt_id = $2
        WHERE cp.registration_id = $1
        ORDER BY cp.position`,
      [reg.id, attempt.id],
    );
    return {
      // By the server's clock, so a wrong clock on the phone changes nothing.
      test: { level: Number(reg.level), secondsLeft: Math.floor((deadline - now) / 1000) },
      questions: questions.map((q) => ({
        id: Number(q.id),
        position: q.position,
        type: q.type,
        numbers: q.numbers.map(Number),
        answerGiven: q.answer_given === null ? null : Number(q.answer_given),
        skipped: q.skipped,
      })),
    };
  });
}

/**
 * Saves one answer and marks it. Refused after a submit (SUBMITTED) and from
 * the deadline on (TIME_UP): `now` is when it arrived.
 * body = { phoneKey, paperId, answerGiven, timeTakenMs? }; answerGiven null is a Skip.
 */
export async function saveAnswer({ competitionId, studentId, body = {}, now = new Date() }) {
  const phoneKey = phoneKeyOf(body);
  const paperId = Number(body.paperId);
  if (!Number.isInteger(paperId)) throw new AppError(400, 'REQUIRED', 'Missing question.', 'paperId');
  const { answerGiven } = body;
  if (answerGiven !== null && !isAnswer(answerGiven)) {
    throw new AppError(400, 'INVALID', 'Enter a number.', 'answerGiven');
  }
  const timeTakenMs = body.timeTakenMs == null ? null : wholeNumber(body.timeTakenMs, 'timeTakenMs');
  const reg = await paidRegistration(competitionId, studentId);

  return inTransaction(async (client) => {
    const attempt = await lockAttempt(client, reg);
    if (!attempt) throw new AppError(409, 'NOT_STARTED', 'You have not started this exam.');
    // Before anything else, so a phone always learns that its answer is lost.
    assertHolds(attempt, phoneKey);
    if (attempt.status !== 'started') throw submitted();
    if (now >= deadlineFor(reg, attempt)) throw new AppError(409, 'TIME_UP', 'Time is up.');

    const paper = (
      await client.query(`SELECT id, answer FROM competition_papers WHERE id = $1 AND registration_id = $2`, [
        paperId,
        reg.id,
      ])
    ).rows[0];
    if (!paper) throw new AppError(404, 'NOT_FOUND', 'No such question.');

    // Only a Skipped question can still change: from no answer to an answer.
    const saved = await client.query(
      `INSERT INTO competition_answers AS a
         (competition_attempt_id, competition_paper_id, answer_given, is_correct, time_taken_ms, answered_at)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (competition_attempt_id, competition_paper_id) DO UPDATE
         SET answer_given = EXCLUDED.answer_given,
             is_correct = EXCLUDED.is_correct,
             time_taken_ms = coalesce(a.time_taken_ms, 0) + coalesce(EXCLUDED.time_taken_ms, 0),
             answered_at = EXCLUDED.answered_at
       WHERE a.answer_given IS NULL AND EXCLUDED.answer_given IS NOT NULL`,
      [
        attempt.id,
        paper.id,
        answerGiven,
        answerGiven === null ? null : isCorrectAnswer(answerGiven, paper.answer),
        timeTakenMs,
        now,
      ],
    );
    if (saved.rowCount) return { ok: true };
    const before = (
      await client.query(
        `SELECT answer_given FROM competition_answers
          WHERE competition_attempt_id = $1 AND competition_paper_id = $2`,
        [attempt.id, paper.id],
      )
    ).rows[0].answer_given;
    // Not saved: Skipped twice, or the phone sent the same answer again.
    if (before !== null && (answerGiven === null || !isCorrectAnswer(answerGiven, before))) {
      throw new AppError(409, 'ALREADY_ANSWERED', 'You have already answered this one.');
    }
    return { ok: true };
  });
}

/**
 * The Student hands in their paper. Handing in twice is fine (returns the
 * status), also from a phone that no longer holds it. `timeUp`: the clock did it.
 */
export async function submitAttempt({ competitionId, studentId, body = {}, now = new Date() }) {
  const phoneKey = phoneKeyOf(body);
  const reg = await paidRegistration(competitionId, studentId);
  return inTransaction(async (client) => {
    const attempt = await lockAttempt(client, reg);
    if (!attempt) throw new AppError(409, 'NOT_STARTED', 'You have not started this exam.');
    if (attempt.status !== 'started') {
      const timeUp = new Date(attempt.submitted_at) >= deadlineFor(reg, attempt);
      return { ok: true, status: attempt.status, timeUp };
    }
    assertHolds(attempt, phoneKey);
    const seconds = Math.max(0, Math.floor((now - new Date(attempt.started_at)) / 1000));
    await client.query(
      `UPDATE competition_attempts SET status = 'submitted', submitted_at = $2, time_taken_seconds = $3 WHERE id = $1`,
      [attempt.id, now, seconds],
    );
    return { ok: true, status: 'submitted', timeUp: false };
  });
}

/** The competition clock hands in every started paper whose deadline has come. */
export async function autoSubmitExpired(now = new Date()) {
  await query(
    `UPDATE competition_attempts ca
        SET status = 'auto_submitted',
            submitted_at = ${DEADLINE_SQL},
            time_taken_seconds = GREATEST(0, floor(extract(epoch FROM (${DEADLINE_SQL} - ca.started_at)))::int)
       FROM registrations r
       JOIN competitions c ON c.id = r.competition_id
      WHERE ca.registration_id = r.id
        AND ca.status = 'started'
        AND ${DEADLINE_SQL} <= $1`,
    [now],
  );
}

/**
 * Where one Competition is for the Student now. `until` is when the clock
 * changes the answer, so the app can ask again then. `fullTime`: starting now
 * (or when the Slot opens) still gives every minute.
 */
function stateNow(row, { slotStart, startBy, slotEnd }, now) {
  if (!row.attempt_id) {
    if (now < slotStart) return { state: 'coming', until: slotStart, fullTime: true };
    if (now < startBy) return { state: 'open', until: startBy, fullTime: true };
    return now < slotEnd ? { state: 'open', until: slotEnd } : { state: 'absent' };
  }
  if (row.attempt_status === 'started') {
    const until = deadlineFor(row, row);
    if (now < until) return { state: 'open', until };
  }
  return { state: row.competition_status === 'results_released' ? 'results_out' : 'handed_in' };
}

/** The Student's own Competitions, paid ones only, the latest Slot first (student app #23). */
export async function studentCompetitions({ studentId, now = new Date() }) {
  const { rows } = await query(
    `SELECT c.id, c.name, c.exam_opens_at, c.time_limit_minutes, c.status AS competition_status, r.slot,
            -- The Level is locked and the Paper drawn when registration closes (D-60).
            CASE WHEN c.status = 'registration_open' THEN s.level ELSE r.level END AS level,
            coalesce((SELECT nullif(count(*), 0)::int FROM competition_papers p WHERE p.registration_id = r.id),
                     c.question_count) AS paper_length,
            ca.id AS attempt_id, ca.status AS attempt_status, ca.started_at, ca.score, ca.time_taken_seconds,
            ca.rank_in_level
       FROM registrations r
       JOIN competitions c ON c.id = r.competition_id
       JOIN students s ON s.id = r.student_id
       LEFT JOIN competition_attempts ca ON ca.registration_id = r.id
      WHERE r.student_id = $1 AND r.paid AND c.status <> 'draft'
      ORDER BY c.id DESC`,
    [studentId],
  );
  const list = rows.map((row) => {
    const { slotStart, slotEnd } = slotWindow(row);
    const minutes = Number(row.time_limit_minutes);
    // The last moment to start and still get every minute.
    const startBy = new Date(slotEnd.getTime() - minutes * 60_000);
    const { state, until, fullTime = false } = stateNow(row, { slotStart, startBy, slotEnd }, now);
    return {
      id: Number(row.id),
      name: row.name,
      state,
      opensAt: slotStart.toISOString(),
      closesAt: slotEnd.toISOString(),
      startBy: startBy.toISOString(),
      fullTime,
      // Open, and inside it already: Continue, not Start.
      started: state === 'open' && row.attempt_id !== null,
      secondsToChange: until ? Math.ceil((until - now) / 1000) : null,
      questionCount: Number(row.paper_length),
      minutes,
      levelName: levelName(Number(row.level)),
      // Nothing about marks or rank leaves the server before the release.
      result:
        state === 'results_out'
          ? {
              score: row.score,
              outOf: Number(row.paper_length),
              timeTakenSeconds: row.time_taken_seconds,
              rankInLevel: row.rank_in_level,
            }
          : null,
    };
  });
  return list.sort((a, b) => b.opensAt.localeCompare(a.opensAt));
}

/** The Student's own result, or null until results are released. */
export async function studentResult({ competition, studentId }) {
  if (competition.status !== 'results_released') return null;
  const { rows } = await query(
    `SELECT r.level, ca.id AS attempt_id, ca.score, ca.time_taken_seconds, ca.rank_in_level,
            (SELECT count(*)::int FROM competition_papers p WHERE p.registration_id = r.id) AS paper_length
       FROM registrations r
       LEFT JOIN competition_attempts ca ON ca.registration_id = r.id
      WHERE r.competition_id = $1 AND r.student_id = $2 AND r.paid = true`,
    [competition.id, studentId],
  );
  const row = rows[0];
  if (!row) throw new AppError(404, 'NOT_FOUND', 'No registration found.');
  return {
    level: Number(row.level),
    score: row.score,
    // Out of the questions on this Paper, in case the bank ran short at the draw (D-79).
    outOf: Number(row.paper_length) || Number(competition.question_count),
    timeTakenSeconds: row.time_taken_seconds,
    rankInLevel: row.rank_in_level,
    absent: isAbsent(row.attempt_id),
  };
}
