// AOS26: the database query behind the Academy app's Home tiles (app #6).
// Tests swap this function for a pretend one.

import { query } from '../config/db.js';
import { holdsSeatSql } from './student.model.js';
import { accuracySql, levelSatSql } from '../services/attempt.result.js';
import { creditsHeldSql } from '../services/credits.js';
import { HANDED_IN_SQL } from '../services/assessment.attempt.js';

// A finished attempt (the student pressed Submit, or the clock did).
const DONE = HANDED_IN_SQL;

export const academyHomeStore = {
  /** The academy's plan facts and how many students hold a seat, or undefined. */
  async summaryRow(academyId) {
    const { rows } = await query(
      `SELECT a.id, a.name, a.status, a.plan_ends_at, a.student_limit, a.credits_total, a.credits_used,
              (SELECT count(*) FROM students s
                WHERE s.academy_id = a.id AND ${holdsSeatSql('s')}) AS students_used,
              ${creditsHeldSql('a')} AS credits_held
         FROM academies a
        WHERE a.id = $1`,
      [academyId],
    );
    return rows[0];
  },

  /** Students waiting for approval, newest first (#7 Needs you). */
  async waitingStudents(academyId, limit = 20) {
    const { rows } = await query(
      `SELECT id, name, level FROM students
        WHERE academy_id = $1 AND status = 'waiting_approval'
        ORDER BY created_at DESC, id DESC
        LIMIT $2`,
      [academyId, limit],
    );
    return rows;
  },

  /** Unpaid entries in competitions still taking payment, one row per competition. */
  async unpaidEntries(academyId) {
    const { rows } = await query(
      `SELECT c.id AS competition_id, c.name AS competition_name, c.exam_opens_at,
              count(*) AS entries, c.fee_per_student_paise
         FROM registrations r
         JOIN competitions c ON c.id = r.competition_id
        WHERE r.academy_id = $1 AND NOT r.paid AND c.fee_per_student_paise > 0
          AND c.status = 'registration_open'
        GROUP BY c.id
        ORDER BY c.exam_opens_at, c.id`,
      [academyId],
    );
    return rows;
  },

  /** The latest sent assessment with at least one finished attempt, per level. */
  async lastTestByLevel(academyId) {
    const { rows } = await query(
      `WITH last AS (
         SELECT t.id, t.name, t.sent_at FROM assessments t
          WHERE t.academy_id = $1 AND t.status <> 'draft'
            AND EXISTS (SELECT 1 FROM attempts at WHERE at.assessment_id = t.id AND at.status IN ${DONE})
          ORDER BY t.sent_at DESC NULLS LAST, t.id DESC
          LIMIT 1)
       SELECT last.id, last.name, last.sent_at, ${levelSatSql('at', 's')} AS level,
              count(*) AS took, round(avg(${accuracySql('at', 's')}), 1) AS average_accuracy
         FROM last
         JOIN attempts at ON at.assessment_id = last.id AND at.academy_id = $1 AND at.status IN ${DONE}
         JOIN students s ON s.id = at.student_id
        GROUP BY last.id, last.name, last.sent_at, ${levelSatSql('at', 's')}
        ORDER BY level`,
      [academyId],
    );
    return rows;
  },

  /** The best student in each level: highest average accuracy over finished attempts. */
  async topStudents(academyId) {
    const { rows } = await query(
      `SELECT DISTINCT ON (s.level) s.level, s.id, s.name,
              round(avg(${accuracySql('at', 's')}), 1) AS average_accuracy, count(*) AS tests
         FROM attempts at
         JOIN students s ON s.id = at.student_id
        WHERE at.academy_id = $1 AND s.academy_id = $1 AND at.status IN ${DONE}
        GROUP BY s.level, s.id, s.name
        ORDER BY s.level, avg(${accuracySql('at', 's')}) DESC NULLS LAST, sum(at.time_taken_seconds), s.id`,
      [academyId],
    );
    return rows;
  },

  /** Recent assessments, running ones first. */
  async recentAssessments(academyId, limit = 5) {
    const { rows } = await query(
      `SELECT t.id, t.name, t.status, t.sent_at,
              count(at.id) AS assigned,
              count(at.id) FILTER (WHERE at.status IN ${DONE}) AS took,
              round(avg(at.score) FILTER (WHERE at.status IN ${DONE}), 1) AS average_score
         FROM assessments t
         LEFT JOIN attempts at ON at.assessment_id = t.id AND at.academy_id = $1
        WHERE t.academy_id = $1 AND t.status <> 'draft'
        GROUP BY t.id
        ORDER BY (t.status = 'sent') DESC, t.sent_at DESC NULLS LAST, t.id DESC
        LIMIT $2`,
      [academyId, limit],
    );
    return rows;
  },
};
