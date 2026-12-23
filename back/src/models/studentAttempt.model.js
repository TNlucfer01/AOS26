// AOS26: a student's own Attempts ("tests" on their screens), for the Student app's Home and Tests tab
// (student app #6). Every query takes the student from the caller, who takes
// it from the login token, so nobody can read another student's tests.

import { query } from '../config/db.js';
import { ATTEMPT_DEADLINE_SQL, HANDED_IN_SQL } from '../services/academy.assessment.js';
import { paperLengthSql } from '../services/attempt.result.js';

export const studentAttemptStore = {
  /**
   * The student's Attempts with what the lists show: how many questions,
   * never the questions. `list` is where it goes:
   *  'to_take'   can start it, or is inside it
   *  'finished'  handed in by the student or the clock
   *  'missed'    ended before they started
   * To take: the one that ends first is first. The others: newest first.
   */
  async listForStudent(studentId) {
    const { rows } = await query(
      `SELECT x.* FROM (
         SELECT at.id, t.name, t.time_limit_minutes, t.ends_at, t.closed_at,
                ${paperLengthSql('at', 's')} AS question_count,
                at.started_at, ${ATTEMPT_DEADLINE_SQL} AS deadline,
                at.submitted_at, at.score, at.time_taken_seconds,
                CASE WHEN at.status IN ${HANDED_IN_SQL} THEN 'finished'
                     WHEN at.status = 'started' OR t.status = 'sent' THEN 'to_take'
                     ELSE 'missed' END AS list
           FROM attempts at
           JOIN students s ON s.id = at.student_id
           JOIN assessments t ON t.id = at.assessment_id AND t.academy_id = at.academy_id
          WHERE at.student_id = $1 AND at.academy_id = s.academy_id AND t.status <> 'draft') x
        ORDER BY CASE WHEN x.list = 'to_take' THEN coalesce(x.deadline, x.ends_at) END,
                 coalesce(x.submitted_at, x.closed_at) DESC, x.id DESC`,
      [studentId],
    );
    return rows;
  },
};
