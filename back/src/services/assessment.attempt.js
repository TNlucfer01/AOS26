// AOS26: Assessment Attempt module, as services/competition.attempt.js is for
// Competitions (D-71; architecture review 24 Dec 2026, card 6).
//
// One place owns a student's Attempt at an Assessment, a "test" on their screen:
//   start    -> before the Assessment ends; opening it again gives the same
//               Attempt, its deadline and the answers so far
//   answer   -> until the deadline, and Late answers for 10 minutes after it
//   hand in  -> by the student, or by the clock at the deadline
//   marks    -> one way, whoever handed it in, and again after a Late answer
//
// How an answer is saved (the phone's hold, Skip) is in services/answering.js.
// Every function here takes the student from the caller, who takes it from the
// login token, so nobody can touch another student's Attempt. `now` is passed
// in, so tests can use a fake clock.

import { inTransaction, query } from '../config/db.js';
import { AppError } from '../utils/httpError.js';
import { answering, onlyResult, secondsTaken } from './answering.js';
import { accuracySql, levelSatSql, paperLengthSql, rightCountSql } from './attempt.result.js';

// ---- the rules -------------------------------------------------------------

/**
 * When a started Attempt is handed in by the clock: start + the time limit.
 * The Assessment's end does not cut it short (AD-12): a student who started
 * before the end keeps their full minutes. ATTEMPT_DEADLINE_SQL is the same
 * rule for the clock and the lists; keep the two in step.
 */
export function attemptDeadline({ startedAt, minutes }) {
  return new Date(new Date(startedAt).getTime() + Number(minutes) * 60_000);
}

/** attemptDeadline as SQL. Needs `at` (attempts) and `t` (assessments) in the query. */
export const ATTEMPT_DEADLINE_SQL = `(at.started_at + make_interval(mins => t.time_limit_minutes::int))`;

/** How long after the deadline an answer given in time may still arrive (SD-6). */
const LATE_ANSWERS_MINUTES = 10;
export const LATE_ANSWERS_SQL = `make_interval(mins => ${LATE_ANSWERS_MINUTES})`;

/** When the last Late answer may arrive. Needs `at` and `t`, like the deadline. */
export const LATE_ANSWERS_END_SQL = `(${ATTEMPT_DEADLINE_SQL} + ${LATE_ANSWERS_SQL})`;

/**
 * The Attempt statuses that count as handed in: the student pressed Hand in
 * ('submitted') or the clock did ('auto_submitted'). Every "took it" count,
 * result and review asks this, so a new handed-in status is one edit here.
 */
export const HANDED_IN = Object.freeze(['submitted', 'auto_submitted']);

/** The same list as SQL, for `at.status IN ${HANDED_IN_SQL}`. */
export const HANDED_IN_SQL = `(${HANDED_IN.map((s) => `'${s}'`).join(', ')})`;

const answers = answering({
  tables: {
    questions: 'assessment_questions',
    answers: 'answers',
    attemptId: 'attempt_id',
    questionId: 'assessment_question_id',
  },
  word: 'test',
});

const paperOf = (at) => ({ assessment_id: at.assessment_id, level: at.level });

const deadlineOf = (at) => attemptDeadline({ startedAt: at.started_at, minutes: at.time_limit_minutes });

/**
 * The phone did it before the time ran out, and it may still arrive. The
 * phone's word for when it was, trusted for Assessments (SD-6).
 */
const inTimeButLate = (secondsLeft, at, now) =>
  secondsLeft > 0 && now < deadlineOf(at).getTime() + LATE_ANSWERS_MINUTES * 60_000;

/** The moment the test's timer showed `secondsLeft`; now, if the phone didn't say. */
function whenOnTimer(secondsLeft, at, now) {
  if (secondsLeft === null) return now;
  return new Date(Math.max(new Date(at.started_at), Math.min(now, deadlineOf(at) - secondsLeft * 1000)));
}

export const noSuchTest = () => new AppError(404, 'NOT_FOUND', 'No such test.');
const notStarted = () => new AppError(409, 'NOT_STARTED', 'Start the test first.');
const alreadyHandedIn = () => new AppError(409, 'ALREADY_HANDED_IN', 'This test is already handed in.');

// ---- an Attempt's life -----------------------------------------------------

/** Is this assessment running at `now`? Past its end it is not, even before the clock closes it. */
export function assessmentRunning({ status, ends_at: endsAt }, now) {
  return status === 'sent' && (!endsAt || new Date(endsAt) > now);
}

/**
 * Starts the student's Attempt, or opens it again: the same Attempt, its
 * deadline and the answers so far. The questions come without right answers.
 *
 * The phone that opens it holds it from then on (SD-11). With takeOver false a
 * phone only asks for its own test again, after it slept.
 */
export async function startAttempt({ studentId, attemptId, phoneKey, takeOver, now }) {
  return inTransaction(async (client) => {
    const at = await lockAttempt(client, studentId, attemptId);
    if (HANDED_IN.includes(at.status)) throw alreadyHandedIn();
    if (at.status === 'assigned') {
      if (!assessmentRunning({ status: at.assessment_status, ends_at: at.ends_at }, now)) {
        throw new AppError(409, 'TEST_ENDED', 'This test has ended.');
      }
      at.started_at = now;
    } else if (!takeOver) {
      answers.assertHolds(at, phoneKey);
    }
    await client.query(
      `UPDATE attempts SET status = 'started', started_at = $2, phone_key = $3 WHERE id = $1`,
      [attemptId, at.started_at, phoneKey],
    );
    const questions = await answers.questions(client, { attemptId, paper: paperOf(at) });
    return { ...at, deadline: deadlineOf(at), questions };
  });
}

/**
 * Saves answers in order and marks them; an answer of null is a Skip. Each one
 * is { questionId, answer, timeTakenMs, secondsLeft }, and gets its own result
 * (services/answering.js): one that is refused doesn't stop the others.
 *
 * Late answers (SD-6): one given in time still counts when it arrives up to
 * 10 minutes after the deadline, and the marks are worked out again.
 */
export async function saveAnswers({ studentId, attemptId, phoneKey, answers: given, now }) {
  return inTransaction(async (client) => {
    const at = await lockAttempt(client, studentId, attemptId);
    if (at.status === 'assigned') throw notStarted();
    // Before anything else, so a phone always learns that its answer is lost.
    answers.assertHolds(at, phoneKey);
    const isOpen = (secondsLeft) => {
      const inTime = inTimeButLate(secondsLeft, at, now);
      return at.status === 'started'
        ? now < deadlineOf(at) || inTime
        : at.status === 'auto_submitted' && inTime;
    };
    const results = await answers.save(client, {
      attemptId,
      paper: paperOf(at),
      answers: given.map((a) => {
        if (a.error) return a;
        if (!isOpen(a.secondsLeft)) return { error: alreadyHandedIn() };
        return { ...a, answeredAt: whenOnTimer(a.secondsLeft, at, now) };
      }),
    });
    // The clock handed it in before these answers arrived.
    if (at.status === 'auto_submitted' && results.some((r) => r.changed)) {
      await markAttempts(client, [attemptId]);
    }
    return results;
  });
}

/** Saves one answer, or throws why not. */
export async function saveAnswer({ studentId, attemptId, phoneKey, now, ...answer }) {
  onlyResult(await saveAnswers({ studentId, attemptId, phoneKey, now, answers: [answer] }));
}

/**
 * Hands the Attempt in. Handing in again, or after the clock did it, changes
 * nothing. Neither does a phone that no longer holds it, once it is handed in.
 */
export async function handInAttempt({ studentId, attemptId, phoneKey, secondsLeft, now }) {
  return inTransaction(async (client) => {
    const at = await lockAttempt(client, studentId, attemptId);
    if (at.status === 'assigned') throw notStarted();
    if (at.status === 'started') answers.assertHolds(at, phoneKey);
    const deadline = deadlineOf(at);
    // Pressed in time without internet, and arrived later.
    const inTime = inTimeButLate(secondsLeft, at, now);
    const open =
      at.status === 'started' || (at.status === 'auto_submitted' && inTime && at.phone_key === phoneKey);
    if (!open) return;
    const timeUp = now >= deadline && !inTime;
    const handedInAt = timeUp ? deadline : whenOnTimer(secondsLeft, at, now);
    await client.query(
      `UPDATE attempts SET status = $2, submitted_at = $3, time_taken_seconds = $4 WHERE id = $1`,
      [
        attemptId,
        timeUp ? 'auto_submitted' : 'submitted',
        handedInAt,
        secondsTaken(at.started_at, handedInAt),
      ],
    );
    await markAttempts(client, [attemptId]);
  });
}

/**
 * The clock: hands in every started Attempt whose minutes are up, whether its
 * Assessment is still running or closed while they were in it. Safe to run
 * again and again. Returns how many it handed in.
 */
export async function autoSubmitExpired(now = new Date()) {
  return inTransaction(async (client) => {
    // Lock first, mark second: a student's last answer may be saving right
    // now, and the marks must count it.
    const { rows } = await client.query(
      `SELECT at.id FROM attempts at JOIN assessments t ON t.id = at.assessment_id
        WHERE at.status = 'started' AND ${ATTEMPT_DEADLINE_SQL} <= $1
        ORDER BY at.id
          FOR UPDATE OF at`,
      [now],
    );
    if (!rows.length) return 0;
    const ids = rows.map((r) => r.id);
    await client.query(
      `UPDATE attempts at
          SET status = 'auto_submitted',
              submitted_at = ${ATTEMPT_DEADLINE_SQL},
              time_taken_seconds = t.time_limit_minutes::int * 60
         FROM assessments t
        WHERE t.id = at.assessment_id AND at.id = ANY($1::bigint[])`,
      [ids],
    );
    await markAttempts(client, ids);
    return ids.length;
  });
}

/**
 * The marks of the student's own Attempt, once it is handed in; undefined
 * before that.
 */
export async function attemptMarks({ studentId, attemptId }) {
  const { rows } = await query(
    `SELECT at.id, at.assessment_id, t.name, at.status, at.submitted_at, at.score,
            ${accuracySql('at', 's')} AS accuracy_percent, at.time_taken_seconds,
            ${levelSatSql('at', 's')} AS level,
            ${paperLengthSql('at', 's')} AS out_of,
            (SELECT count(*)::int FROM answers a
              WHERE a.attempt_id = at.id AND a.answer_given IS NOT NULL) AS answered
       FROM attempts at
       JOIN students s ON s.id = at.student_id
       JOIN assessments t ON t.id = at.assessment_id
      WHERE at.id = $1 AND at.student_id = $2 AND at.academy_id = s.academy_id
        AND at.status IN ${HANDED_IN_SQL}`,
    [attemptId, studentId],
  );
  return rows[0];
}

/** The one place an Attempt gets its score and accuracy, again if it had them. */
async function markAttempts(client, ids) {
  await client.query(
    `UPDATE attempts at
        SET score = marks.score,
            accuracy_percent = round(100.0 * marks.score / nullif(marks.out_of, 0), 2)
       FROM (SELECT x.id, ${rightCountSql('x.id')} AS score, ${paperLengthSql('x', 's')} AS out_of
               FROM attempts x JOIN students s ON s.id = x.student_id
              WHERE x.id = ANY($1::bigint[])) marks
      WHERE at.id = marks.id`,
    [ids],
  );
}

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
