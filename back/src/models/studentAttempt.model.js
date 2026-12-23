// AOS26: a student's own Attempts ("tests" on their screens), for the Student app's Home and Tests tab
// (student app #6). Every query takes the student from the caller, who takes
// it from the login token, so nobody can read another student's tests.

import { inTransaction, query } from '../config/db.js';
import {
  ATTEMPT_DEADLINE_SQL,
  attemptDeadline,
  HANDED_IN,
  HANDED_IN_SQL,
} from '../services/academy.assessment.js';
import { accuracySql, levelSatSql, paperLengthSql, rightCountSql } from '../services/attempt.result.js';
import { isCorrectAnswer } from '../services/question.rules.js';
import { AppError } from '../utils/httpError.js';

export const studentAttemptStore = {
  /**
   * The student's Attempts with what the lists show: how many questions,
   * never the questions. `list` is where it goes:
   *  'to_take'   can start it, or is inside it
   *  'finished'  handed in by the student or the clock
   *  'missed'    ended before they started
   * To take: a running one first, then the one that ends first. The others: newest first.
   */
  async listForStudent(studentId) {
    const { rows } = await query(
      `SELECT x.* FROM (
         SELECT at.id, t.name, t.time_limit_minutes, t.ends_at, t.closed_at,
                ${paperLengthSql('at', 's')} AS question_count,
                at.started_at, ${ATTEMPT_DEADLINE_SQL} AS deadline,
                at.submitted_at, at.score, at.time_taken_seconds,
                (SELECT min(q.position) FROM assessment_questions q
                  WHERE q.assessment_id = at.assessment_id AND q.level = ${levelSatSql('at', 's')}
                    AND NOT EXISTS (SELECT 1 FROM answers a
                                     WHERE a.attempt_id = at.id AND a.assessment_question_id = q.id)
                ) AS next_question,
                CASE WHEN at.status IN ${HANDED_IN_SQL} THEN 'finished'
                     WHEN at.status = 'started' OR t.status = 'sent' THEN 'to_take'
                     ELSE 'missed' END AS list
           FROM attempts at
           JOIN students s ON s.id = at.student_id
           JOIN assessments t ON t.id = at.assessment_id AND t.academy_id = at.academy_id
          WHERE at.student_id = $1 AND at.academy_id = s.academy_id AND t.status <> 'draft') x
        ORDER BY (x.list = 'to_take' AND x.started_at IS NOT NULL) DESC,
                 CASE WHEN x.list = 'to_take' THEN coalesce(x.deadline, x.ends_at) END,
                 coalesce(x.submitted_at, x.closed_at) DESC, x.id DESC`,
      [studentId],
    );
    return rows;
  },

  /**
   * Starts the student's Attempt, or opens it again: the same Attempt, its
   * deadline and the answers so far. The questions come without right answers.
   *
   * The phone that opens it holds it from then on (SD-11). With takeOver
   * false a phone only asks for its own test again, after it slept.
   */
  async start(studentId, attemptId, { phoneKey, takeOver }, now) {
    return inTransaction(async (client) => {
      const at = await lockAttempt(client, studentId, attemptId);
      if (HANDED_IN.includes(at.status)) throw alreadyHandedIn();
      if (at.status === 'assigned') {
        if (at.assessment_status !== 'sent' || (at.ends_at && new Date(at.ends_at) <= now)) {
          throw new AppError(409, 'TEST_ENDED', 'This test has ended.');
        }
        at.started_at = now;
      } else if (!takeOver) {
        assertHolds(at, phoneKey);
      }
      await client.query(
        `UPDATE attempts SET status = 'started', started_at = $2, phone_key = $3 WHERE id = $1`,
        [attemptId, at.started_at, phoneKey],
      );
      const { rows: questions } = await client.query(
        `SELECT q.id, q.position, q.type, q.numbers, a.answer_given,
                (a.id IS NOT NULL AND a.answer_given IS NULL) AS skipped
           FROM assessment_questions q
           LEFT JOIN answers a ON a.assessment_question_id = q.id AND a.attempt_id = $3
          WHERE q.assessment_id = $1 AND q.level = $2
          ORDER BY q.position`,
        [at.assessment_id, at.level, attemptId],
      );
      return { ...at, deadline: deadlineOf(at), questions };
    });
  },

  /**
   * Saves one answer and marks it; an answer of null is a Skip. A given answer stays as it is (SD-8), but
   * the same one again is fine, so the phone can safely retry.
   *
   * Late answers (SD-6): one given in time still counts when it arrives up to
   * 10 minutes after the deadline, and the marks are worked out again.
   */
  async saveAnswer(studentId, attemptId, { phoneKey, questionId, answer, timeTakenMs, secondsLeft }, now) {
    return inTransaction(async (client) => {
      const at = await lockAttempt(client, studentId, attemptId);
      if (at.status === 'assigned') throw notStarted();
      // Before anything else, so a phone always learns that its answer is lost.
      assertHolds(at, phoneKey);
      const deadline = deadlineOf(at);
      // The phone's word for when it was given, trusted for Assessments (SD-6).
      const inTime = inTimeButLate(secondsLeft, deadline, now);
      const open =
        at.status === 'started' ? now < deadline || inTime : at.status === 'auto_submitted' && inTime;
      if (!open) throw alreadyHandedIn();
      const givenAt = whenOnTimer(secondsLeft, at, now);
      const question = (
        await client.query(
          `SELECT answer FROM assessment_questions WHERE id = $1 AND assessment_id = $2 AND level = $3`,
          [questionId, at.assessment_id, at.level],
        )
      ).rows[0];
      if (!question) throw new AppError(404, 'NOT_FOUND', 'No such question.');
      // Only a Skipped question can still change: from no answer to an answer.
      const saved = await client.query(
        `INSERT INTO answers AS a
           (attempt_id, assessment_question_id, answer_given, is_correct, time_taken_ms, answered_at)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (attempt_id, assessment_question_id) DO UPDATE
           SET answer_given = EXCLUDED.answer_given,
               is_correct = EXCLUDED.is_correct,
               time_taken_ms = coalesce(a.time_taken_ms, 0) + coalesce(EXCLUDED.time_taken_ms, 0),
               answered_at = EXCLUDED.answered_at
         WHERE a.answer_given IS NULL AND EXCLUDED.answer_given IS NOT NULL`,
        [
          attemptId,
          questionId,
          answer,
          answer === null ? null : isCorrectAnswer(answer, question.answer),
          timeTakenMs,
          givenAt,
        ],
      );
      if (saved.rowCount) {
        // The clock handed it in before this answer arrived.
        if (at.status === 'auto_submitted') await markAttempt(client, attemptId);
        return;
      }
      const before = (
        await client.query(
          `SELECT answer_given FROM answers WHERE attempt_id = $1 AND assessment_question_id = $2`,
          [attemptId, questionId],
        )
      ).rows[0].answer_given;
      // Not saved: skipped twice (before is null), or answered already.
      if (before !== null && (answer === null || !isCorrectAnswer(answer, before))) {
        throw new AppError(409, 'ALREADY_ANSWERED', 'You have already answered this one.');
      }
    });
  },

  /**
   * Hands the Attempt in and returns its marks. Handing in again, or after the
   * clock did it, only returns the marks. So does a phone that no longer
   * holds it, once it is handed in.
   */
  async handIn(studentId, attemptId, { phoneKey, secondsLeft }, now) {
    return inTransaction(async (client) => {
      const at = await lockAttempt(client, studentId, attemptId);
      if (at.status === 'assigned') throw notStarted();
      const deadline = deadlineOf(at);
      // Pressed in time without internet, and arrived later.
      const inTime = inTimeButLate(secondsLeft, deadline, now);
      if (at.status === 'started') assertHolds(at, phoneKey);
      if (
        at.status === 'started' ||
        (at.status === 'auto_submitted' && inTime && at.phone_key === phoneKey)
      ) {
        const timeUp = now >= deadline && !inTime;
        const handedInAt = timeUp ? deadline : whenOnTimer(secondsLeft, at, now);
        await client.query(
          `UPDATE attempts at
              SET status = $2, submitted_at = $3, time_taken_seconds = $4
            WHERE at.id = $1`,
          [
            attemptId,
            timeUp ? 'auto_submitted' : 'submitted',
            handedInAt,
            Math.max(0, Math.floor((handedInAt - new Date(at.started_at)) / 1000)),
          ],
        );
        await markAttempt(client, attemptId);
      }
      return (await client.query(MARKS_SQL, [attemptId, studentId])).rows[0];
    });
  },

  /**
   * A handed-in Attempt question by question. The right answers come only
   * when `answersOpen`; until then `answersExpectedAt` says when to look again.
   */
  async review(studentId, attemptId, now) {
    const at = (await query(MARKS_SQL, [attemptId, studentId])).rows[0];
    if (!at) throw noSuchTest();
    const { open, expected_at } = (await query(RIGHT_ANSWERS_SQL, [at.assessment_id, now])).rows[0];
    const { rows: questions } = await query(
      `SELECT q.position, q.type, q.numbers, q.answer, a.answer_given, a.is_correct
         FROM assessment_questions q
         LEFT JOIN answers a ON a.assessment_question_id = q.id AND a.attempt_id = $3
        WHERE q.assessment_id = $1 AND q.level = $2
        ORDER BY q.position`,
      [at.assessment_id, at.level, attemptId],
    );
    return { attempt: at, questions, answersOpen: open, answersExpectedAt: open ? null : expected_at };
  },
};

/** How long after the deadline an answer given in time may still arrive (SD-6). */
const LATE_ANSWERS_MINUTES = 10;
const LATE_ANSWERS_SQL = `make_interval(mins => ${LATE_ANSWERS_MINUTES})`;

/** The marks of the student's own Attempt ($1, of student $2), once it is handed in. */
const MARKS_SQL = `
  SELECT at.id, at.assessment_id, t.name, at.status, at.submitted_at, at.score,
         ${accuracySql('at', 's')} AS accuracy_percent, at.time_taken_seconds,
         ${levelSatSql('at', 's')} AS level,
         ${paperLengthSql('at', 's')} AS out_of,
         (SELECT count(*)::int FROM answers a
           WHERE a.attempt_id = at.id AND a.answer_given IS NOT NULL) AS answered
    FROM attempts at
    JOIN students s ON s.id = at.student_id
    JOIN assessments t ON t.id = at.assessment_id
   WHERE at.id = $1 AND at.student_id = $2 AND at.academy_id = s.academy_id
     AND at.status IN ${HANDED_IN_SQL}`;

/**
 * Whether the right answers of Assessment $1 may show (SD-14): it is closed,
 * nobody is inside it, and what the clock handed in is too old for Late
 * answers at $2 (now). `expected_at` is when that should be true; before the end that is
 * the end time, which someone still inside then moves on.
 */
const RIGHT_ANSWERS_SQL = `
  SELECT t.status = 'closed' AND count(at.id) = 0 AS open,
         greatest(CASE WHEN t.status = 'sent' THEN t.ends_at END,
                  max(${ATTEMPT_DEADLINE_SQL}) + ${LATE_ANSWERS_SQL}) AS expected_at
    FROM assessments t
    LEFT JOIN attempts at ON at.assessment_id = t.id
         AND (at.status = 'started' OR (at.status = 'auto_submitted' AND at.submitted_at > $2::timestamptz - ${LATE_ANSWERS_SQL}))
   WHERE t.id = $1
   GROUP BY t.id`;

const deadlineOf = (at) => attemptDeadline({ startedAt: at.started_at, minutes: at.time_limit_minutes });

/** The phone did it before the time ran out, and it may still arrive. */
const inTimeButLate = (secondsLeft, deadline, now) =>
  secondsLeft > 0 && now < deadline.getTime() + LATE_ANSWERS_MINUTES * 60_000;

/** The moment the test's timer showed [secondsLeft]; now, if the phone didn't say. */
function whenOnTimer(secondsLeft, at, now) {
  if (secondsLeft === null) return now;
  return new Date(Math.max(new Date(at.started_at), Math.min(now, deadlineOf(at) - secondsLeft * 1000)));
}

/** Works out the score and accuracy, again if it had them. */
async function markAttempt(client, attemptId) {
  await client.query(
    `UPDATE attempts at SET score = ${rightCountSql('at.id')}, accuracy_percent = NULL WHERE at.id = $1`,
    [attemptId],
  );
  // Accuracy needs the score just saved.
  await client.query(
    `UPDATE attempts at SET accuracy_percent = ${accuracySql('at', 's')}
       FROM students s WHERE s.id = at.student_id AND at.id = $1`,
    [attemptId],
  );
}

const noSuchTest = () => new AppError(404, 'NOT_FOUND', 'No such test.');
const notStarted = () => new AppError(409, 'NOT_STARTED', 'Start the test first.');
/** The test is on the phone that opened it last (SD-11). */
function assertHolds(at, phoneKey) {
  if (at.phone_key !== phoneKey) {
    throw new AppError(409, 'TEST_MOVED', 'This test moved to another phone.');
  }
}

const alreadyHandedIn = () => new AppError(409, 'ALREADY_HANDED_IN', 'This test is already handed in.');

/**
 * The student's own Attempt with its Assessment, locked until the transaction
 * ends. The Assessment first, like close(), so a Start and a close can't cross.
 */
async function lockAttempt(client, studentId, attemptId) {
  const t = (
    await client.query(
      `SELECT t.id, t.name, t.status, t.ends_at, t.time_limit_minutes
         FROM assessments t
        WHERE t.status <> 'draft'
          AND t.id = (SELECT assessment_id FROM attempts WHERE id = $1 AND student_id = $2)
          FOR SHARE`,
      [attemptId, studentId],
    )
  ).rows[0];
  if (!t) throw noSuchTest();
  const at = (
    await client.query(
      `SELECT at.id, at.assessment_id, at.status, at.started_at, at.phone_key, ${levelSatSql('at', 's')} AS level
         FROM attempts at JOIN students s ON s.id = at.student_id
        WHERE at.id = $1 AND at.student_id = $2 AND at.academy_id = s.academy_id
          FOR UPDATE OF at`,
      [attemptId, studentId],
    )
  ).rows[0];
  if (!at) throw noSuchTest(); // the academy removed the student just now
  return {
    ...at,
    name: t.name,
    assessment_status: t.status,
    ends_at: t.ends_at,
    time_limit_minutes: t.time_limit_minutes,
  };
}
