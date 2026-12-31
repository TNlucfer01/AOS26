// AOS26: how a student does with each type of sum, over several handed-in
// Assessments (D-95): Add and subtract, Multiply, Divide. The Academy app's
// student page and the Student app's Progress both ask here.

import { query } from '../config/db.js';
import { HANDED_IN_SQL } from '../services/assessment.attempt.js';
import { levelSatSql } from '../services/attempt.result.js';
import { QUESTION_TYPES } from '../services/question.rules.js';
import { QUESTION_TYPE_WORDS, wordsFor } from '../services/words.js';
import { percentOf } from '../utils/percent.js';

export const sumTypeStore = {
  /**
   * The student's latest `last` tests, or every test handed in from `since` on.
   * Skipped sums count as not right, as in the marks. Returns { tests, rows }.
   */
  async forStudent(studentId, { last = null, since = null }) {
    const { rows } = await query(
      `WITH taken AS (
         SELECT at.id, at.assessment_id, ${levelSatSql('at', 's')} AS level
           FROM attempts at JOIN students s ON s.id = at.student_id
          WHERE at.student_id = $1 AND at.academy_id = s.academy_id AND at.status IN ${HANDED_IN_SQL}
            AND ($3::timestamptz IS NULL OR at.submitted_at >= $3)
          ORDER BY at.submitted_at DESC, at.id DESC
          LIMIT $2)
       SELECT q.type, count(*)::int AS total, count(*) FILTER (WHERE a.is_correct)::int AS right_count,
              (SELECT count(*)::int FROM taken) AS tests
         FROM taken
         JOIN assessment_questions q ON q.assessment_id = taken.assessment_id AND q.level = taken.level
         LEFT JOIN answers a ON a.attempt_id = taken.id AND a.assessment_question_id = q.id
        GROUP BY q.type`,
      [studentId, last, since],
    );
    return { tests: rows[0]?.tests ?? 0, rows };
  },
};

/** The types the student was asked, in the usual order, with their accuracy. */
export function sumTypesOut(rows) {
  return QUESTION_TYPES.map((type) => rows.find((r) => r.type === type))
    .filter((r) => r && r.total > 0)
    .map((r) => ({
      type: r.type,
      typeWords: wordsFor(QUESTION_TYPE_WORDS, r.type),
      right: r.right_count,
      total: r.total,
      percent: percentOf(r.right_count, r.total),
    }));
}
