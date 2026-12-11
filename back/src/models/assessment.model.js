// AOS26: the owner's read-only view of one academy's assessments (M04,
// academy detail > Assessments tab). Every query filters by academy_id too,
// so an assessment id from another academy finds nothing (multi-tenant rule).

import { query } from '../config/db.js';

// "Conducted" = sent to students (open now, or closed). Drafts are left out.
// out_of: questions per paper. Every level gets the same number of each
// type (question_counts), so it is the same for every student.
const ASSESSMENT_SQL = `
  SELECT t.id, t.public_code, t.name, t.status, t.sent_at, t.closed_at, t.levels,
         (SELECT coalesce(sum(value::int), 0) FROM jsonb_each_text(t.question_counts)) AS out_of,
         count(at.id) FILTER (WHERE at.status IN ('submitted', 'auto_submitted')) AS students_took,
         count(at.id) AS students_assigned,
         round(avg(at.score) FILTER (WHERE at.status IN ('submitted', 'auto_submitted')), 1) AS average_score
    FROM assessments t
    LEFT JOIN attempts at ON at.assessment_id = t.id AND at.academy_id = t.academy_id
   WHERE t.academy_id = $1 AND t.status <> 'draft'`;

export const assessmentStore = {
  /** Every assessment the academy has run, newest first. */
  async listForAcademy(academyId) {
    const { rows } = await query(
      `${ASSESSMENT_SQL} GROUP BY t.id ORDER BY t.sent_at DESC NULLS LAST, t.id DESC`,
      [academyId],
    );
    return rows;
  },

  async find(academyId, assessmentId) {
    const { rows } = await query(`${ASSESSMENT_SQL} AND t.id = $2 GROUP BY t.id`, [academyId, assessmentId]);
    return rows[0];
  },

  /** The students who wrote it, best mark first, then the quickest. */
  async studentsWhoTook(academyId, assessmentId) {
    const { rows } = await query(
      `SELECT s.id AS student_id, s.name, s.roll_no, s.level,
              at.status, at.score, at.time_taken_seconds, at.submitted_at
         FROM attempts at
         JOIN students s ON s.id = at.student_id
        WHERE at.academy_id = $1 AND at.assessment_id = $2
          AND at.status IN ('submitted', 'auto_submitted')
        ORDER BY at.score DESC NULLS LAST, at.time_taken_seconds ASC NULLS LAST, lower(s.name)`,
      [academyId, assessmentId],
    );
    return rows;
  },
};
