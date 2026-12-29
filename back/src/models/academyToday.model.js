// AOS26: the queries behind the Academy app's Home for today (D-94). Every row
// is the academy's own.

import { query } from '../config/db.js';
import { HANDED_IN_SQL } from '../services/assessment.attempt.js';
import { accuracySql } from '../services/attempt.result.js';

const INDIA_DAY = (moment) => `(${moment} AT TIME ZONE 'Asia/Kolkata')::date`;

export const academyTodayStore = {
  /**
   * Each active student's latest 7 tests of the last 4 months, newest first:
   * handed in, or Missed. One still open, or being taken, says nothing yet.
   */
  async latestTests(academyId) {
    const { rows } = await query(
      `SELECT * FROM (
         SELECT s.id AS student_id, s.name, s.level, at.status IN ${HANDED_IN_SQL} AS taken,
                CASE WHEN at.status IN ${HANDED_IN_SQL} THEN ${accuracySql('at', 's')} END AS accuracy,
                row_number() OVER (PARTITION BY s.id
                  ORDER BY coalesce(t.closed_at, t.ends_at, at.submitted_at) DESC, at.id DESC) AS n
           FROM students s
           JOIN attempts at ON at.student_id = s.id AND at.academy_id = s.academy_id
           JOIN assessments t ON t.id = at.assessment_id
          WHERE s.academy_id = $1 AND s.status = 'active' AND t.status <> 'draft'
            AND (at.status IN ${HANDED_IN_SQL} OR (t.status = 'closed' AND at.status = 'assigned'))
            AND t.sent_at >= now() - interval '4 months') x
        WHERE x.n <= 7
        ORDER BY x.student_id, x.n`,
      [academyId],
    );
    return rows;
  },

  /** Running Assessments that end today in India, with students who haven't started. */
  async closingToday(academyId, now) {
    const { rows } = await query(
      `SELECT t.id, t.name, t.ends_at, count(at.id)::int AS not_taken
         FROM assessments t
         JOIN attempts at ON at.assessment_id = t.id AND at.status = 'assigned'
        WHERE t.academy_id = $1 AND t.status = 'sent' AND t.ends_at > $2::timestamptz
          AND ${INDIA_DAY('t.ends_at')} = ${INDIA_DAY('$2::timestamptz')}
        GROUP BY t.id
        ORDER BY t.ends_at, t.id`,
      [academyId, now],
    );
    return rows;
  },

  /** This academy's paid entries in today's exams, per Slot that isn't over yet. */
  async examsToday(academyId, now) {
    const { rows } = await query(
      `SELECT c.id AS competition_id, c.name, r.slot, count(*)::int AS students
         FROM registrations r
         JOIN competitions c ON c.id = r.competition_id
        WHERE r.academy_id = $1 AND r.paid AND c.status IN ('registration_open', 'exam_live')
          AND ${INDIA_DAY('c.exam_opens_at')} = ${INDIA_DAY('$2::timestamptz')}
          AND r.slot >= extract(hour FROM $2::timestamptz AT TIME ZONE 'Asia/Kolkata')
        GROUP BY c.id, r.slot
        ORDER BY c.exam_opens_at, c.id, r.slot`,
      [academyId, now],
    );
    return rows;
  },
};
