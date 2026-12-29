// AOS26: Answering: how an answer is saved, the same for an Assessment and a
// Competition (architecture review 24 Dec 2026, card 5).
//
//   * the phone that opened the Attempt last holds it; others are refused (SD-11)
//   * an answer of null is a Skip, and only a Skipped question can still change:
//     a given answer stays, but the same one again is fine, so a phone can retry
//     (SD-5, SD-8)
//   * the time of every visit to a question adds up
//
// Each kind of test brings its own tables and words, and decides for itself
// when it is still open: the deadline and Late answers for an Assessment
// (services/assessment.attempt.js), the Slot for a Competition
// (services/competition.attempt.js). Both call this inside their transaction,
// with the Attempt locked.

import { AppError } from '../utils/httpError.js';
import { isCorrectAnswer } from './question.rules.js';

/**
 * tables: where this kind keeps its questions and its answers.
 *   { questions, answers, attemptId, questionId } = two tables, and the
 *   answers table's columns that point at the Attempt and at the question.
 * word: what a student calls it, for the refusal ("test" or "exam").
 *
 * `paper` below says whose questions: the questions table's columns and the
 * values they must have, e.g. { assessment_id: 5, level: 2 }.
 */
export function answering({ tables: t, word }) {
  const onPaper = (paper, from) =>
    Object.keys(paper)
      .map((column, i) => `q.${column} = $${from + i}`)
      .join(' AND ');

  return {
    /** Refuses a phone that no longer holds the Attempt. Ask this first, so it always learns that. */
    assertHolds(attempt, phoneKey) {
      if (attempt.phone_key !== phoneKey) {
        throw new AppError(409, 'TEST_MOVED', `This ${word} was opened on another phone.`);
      }
    },

    /** The questions in order with the answers so far, and never a right answer. */
    async questions(client, { attemptId, paper }) {
      const { rows } = await client.query(
        `SELECT q.id, q.position, q.type, q.numbers, a.answer_given,
                (a.id IS NOT NULL AND a.answer_given IS NULL) AS skipped
           FROM ${t.questions} q
           LEFT JOIN ${t.answers} a ON a.${t.questionId} = q.id AND a.${t.attemptId} = $1
          WHERE ${onPaper(paper, 2)}
          ORDER BY q.position`,
        [attemptId, ...Object.values(paper)],
      );
      return rows.map((q) => ({
        id: Number(q.id),
        position: Number(q.position),
        type: q.type,
        numbers: q.numbers.map(Number),
        answerGiven: q.answer_given === null ? null : Number(q.answer_given),
        skipped: q.skipped,
      }));
    },

    /**
     * Saves a list of answers in order and marks them, in two queries however
     * long the list is: the database is far away, so each query costs time.
     * The Attempt must be locked, so nothing else changes its answers meanwhile.
     *
     * Gives one result for each answer: { changed }, false when it was the same
     * again, or { error }. An answer that comes in with an `error` keeps it.
     */
    async save(client, { attemptId, paper, answers }) {
      const { rows } = await client.query(
        `SELECT q.id, q.answer AS right_answer, a.id IS NOT NULL AS saved, a.answer_given, a.time_taken_ms
           FROM ${t.questions} q
           LEFT JOIN ${t.answers} a ON a.${t.questionId} = q.id AND a.${t.attemptId} = $1
          WHERE q.id = ANY($2::bigint[]) AND ${onPaper(paper, 3)}`,
        [attemptId, answers.filter((a) => !a.error).map((a) => a.questionId), ...Object.values(paper)],
      );
      const questions = new Map(rows.map((q) => [Number(q.id), q]));
      const changed = new Set();

      const results = answers.map(({ error, questionId, answer, timeTakenMs, answeredAt }) => {
        if (error) return { error };
        const q = questions.get(questionId);
        if (!q) return { error: new AppError(404, 'NOT_FOUND', 'No such question.') };
        const given = q.answer_given;
        if (given !== null && (answer === null || !isCorrectAnswer(answer, given))) {
          return { error: new AppError(409, 'ALREADY_ANSWERED', 'You have already answered this one.') };
        }
        // The same again: Skipped twice, or the phone sent it twice.
        if (q.saved && (given !== null || answer === null)) return { changed: false };
        if (q.time_taken_ms !== null || timeTakenMs !== null) q.time_taken_ms += timeTakenMs;
        Object.assign(q, { saved: true, answer_given: answer, answered_at: answeredAt });
        changed.add(q);
        return { changed: true };
      });

      if (changed.size) {
        const column = (value) => [...changed].map(value);
        await client.query(
          `INSERT INTO ${t.answers}
             (${t.attemptId}, ${t.questionId}, answer_given, is_correct, time_taken_ms, answered_at)
           SELECT $1, * FROM unnest($2::bigint[], $3::numeric[], $4::boolean[], $5::int[], $6::timestamptz[])
           ON CONFLICT (${t.attemptId}, ${t.questionId}) DO UPDATE
             SET answer_given = EXCLUDED.answer_given,
                 is_correct = EXCLUDED.is_correct,
                 time_taken_ms = EXCLUDED.time_taken_ms,
                 answered_at = EXCLUDED.answered_at`,
          [
            attemptId,
            column((q) => q.id),
            column((q) => q.answer_given),
            column((q) => (q.answer_given === null ? null : isCorrectAnswer(q.answer_given, q.right_answer))),
            column((q) => q.time_taken_ms),
            column((q) => q.answered_at),
          ],
        );
      }
      return results;
    },
  };
}

/** The most answers in one request. The app sends the rest in the next one. */
const MAX_ANSWERS = 100;

/**
 * The answers of a request that sends several, each read by `read`. One that
 * can't be read becomes { error }, so it doesn't stop the others.
 */
export function answerList(list, read) {
  if (!Array.isArray(list) || list.length < 1 || list.length > MAX_ANSWERS) {
    throw new AppError(400, 'INVALID', `Send 1 to ${MAX_ANSWERS} answers.`, 'answers');
  }
  return list.map((item) => {
    try {
      return read(item ?? {});
    } catch (error) {
      if (error instanceof AppError) return { error };
      throw error;
    }
  });
}

/** What the app hears about each answer, in the order it sent them. */
export const answerReplies = (results) => ({
  results: results.map(({ error }) =>
    error ? { ok: false, error: { code: error.code, message: error.message } } : { ok: true },
  ),
});

/** The result of a list of one: throws when the answer was refused. */
export function onlyResult([{ error }]) {
  if (error) throw error;
}

/** Whole seconds from Start to handing in, never below 0. */
export function secondsTaken(startedAt, handedInAt) {
  return Math.max(0, Math.floor((new Date(handedInAt) - new Date(startedAt)) / 1000));
}
