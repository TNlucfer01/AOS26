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
        throw new AppError(409, 'TEST_MOVED', `This ${word} moved to another phone.`);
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

    /** Saves one answer and marks it. True when something changed, false when it was the same again. */
    async save(client, { attemptId, paper, questionId, answer, timeTakenMs, answeredAt }) {
      const question = (
        await client.query(`SELECT q.answer FROM ${t.questions} q WHERE q.id = $1 AND ${onPaper(paper, 2)}`, [
          questionId,
          ...Object.values(paper),
        ])
      ).rows[0];
      if (!question) throw new AppError(404, 'NOT_FOUND', 'No such question.');
      const saved = await client.query(
        `INSERT INTO ${t.answers} AS a
           (${t.attemptId}, ${t.questionId}, answer_given, is_correct, time_taken_ms, answered_at)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (${t.attemptId}, ${t.questionId}) DO UPDATE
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
          answeredAt,
        ],
      );
      if (saved.rowCount) return true;
      const before = (
        await client.query(
          `SELECT answer_given FROM ${t.answers} WHERE ${t.attemptId} = $1 AND ${t.questionId} = $2`,
          [attemptId, questionId],
        )
      ).rows[0].answer_given;
      // Not saved: Skipped twice (before is null), or answered already.
      if (before !== null && (answer === null || !isCorrectAnswer(answer, before))) {
        throw new AppError(409, 'ALREADY_ANSWERED', 'You have already answered this one.');
      }
      return false;
    },
  };
}

/** Whole seconds from Start to handing in, never below 0. */
export function secondsTaken(startedAt, handedInAt) {
  return Math.max(0, Math.floor((new Date(handedInAt) - new Date(startedAt)) / 1000));
}
