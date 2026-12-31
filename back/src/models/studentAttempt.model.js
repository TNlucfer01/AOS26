// AOS26: a student's own Attempts ("tests" on their screens), for the Student app's Home, Tests and
// Progress tabs (student app #6). Every query takes the student from the caller, who takes
// it from the login token, so nobody can read another student's tests. Starting, answering and
// handing in are in services/assessment.attempt.js.

import { query } from '../config/db.js';
import {
  ATTEMPT_DEADLINE_SQL,
  attemptMarks,
  HANDED_IN_SQL,
  LATE_ANSWERS_END_SQL,
  LATE_ANSWERS_SQL,
  noSuchTest,
} from '../services/assessment.attempt.js';
import { accuracySql, levelSatSql, paperLengthSql } from '../services/attempt.result.js';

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
                at.submitted_at, at.score, ${accuracySql('at', 's')} AS accuracy_percent, at.time_taken_seconds, ${levelSatSql('at', 's')} AS level,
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
   * A handed-in Attempt question by question. The right answers come only
   * when `answersOpen`; until then `answersExpectedAt` says when to look again.
   */
  async review(studentId, attemptId, now) {
    const at = await attemptMarks({ studentId, attemptId });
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

/**
 * Whether the right answers of Assessment $1 may show (SD-14): it is closed,
 * nobody is inside it, and what the clock handed in is too old for Late
 * answers at $2 (now). `expected_at` is when that should be true; before the end that is
 * the end time, which someone still inside then moves on.
 */
const RIGHT_ANSWERS_SQL = `
  SELECT t.status = 'closed' AND count(at.id) = 0 AS open,
         greatest(CASE WHEN t.status = 'sent' THEN t.ends_at END,
                  max(${LATE_ANSWERS_END_SQL})) AS expected_at
    FROM assessments t
    LEFT JOIN attempts at ON at.assessment_id = t.id
         AND (at.status = 'started' OR (at.status = 'auto_submitted' AND at.submitted_at > $2::timestamptz - ${LATE_ANSWERS_SQL}))
   WHERE t.id = $1
   GROUP BY t.id`;
