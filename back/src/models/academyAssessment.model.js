// AOS26: Academy app assessments (app #16 onward). Every query filters by
// academy_id, so another academy's assessment is never found (multi-tenant
// rule). No query here returns question text (D-46).

import crypto from 'node:crypto';
import { inTransaction, query } from '../config/db.js';
import { assertCan } from '../services/academy.standing.js';
import { AppError } from '../utils/httpError.js';

function makeCode() {
  return `AST-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
}

const LIST_SQL = `
  SELECT t.id, t.public_code, t.name, t.status, t.levels, t.time_limit_minutes, t.ends_at,
         t.sent_at, t.closed_at, t.created_at,
         CASE WHEN t.status = 'draft'
              THEN (SELECT count(*)::int FROM assessment_students x WHERE x.assessment_id = t.id)
              ELSE (SELECT count(*)::int FROM attempts at WHERE at.assessment_id = t.id AND at.academy_id = t.academy_id)
         END AS student_count,
         (SELECT count(*)::int FROM attempts at
           WHERE at.assessment_id = t.id AND at.academy_id = t.academy_id
             AND at.status IN ('submitted', 'auto_submitted')) AS took_count
    FROM assessments t
   WHERE t.academy_id = $1`;

export const academyAssessmentStore = {
  /** Drafts, running and closed: running first, then drafts, then closed, newest first. */
  async list(academyId) {
    const { rows } = await query(
      `${LIST_SQL}
       ORDER BY CASE t.status WHEN 'sent' THEN 0 WHEN 'draft' THEN 1 ELSE 2 END,
                coalesce(t.sent_at, t.created_at) DESC, t.id DESC`,
      [academyId],
    );
    return rows;
  },

  /** What the New assessment form starts from: credits, active students, bank sizes per level. */
  async formFacts(academyId) {
    const academy = (
      await query(`SELECT credits_total, credits_used FROM academies WHERE id = $1`, [academyId])
    ).rows[0];
    const students = (
      await query(
        `SELECT id, name, roll_no, level FROM students
          WHERE academy_id = $1 AND status = 'active' ORDER BY level, lower(name), id`,
        [academyId],
      )
    ).rows;
    const levelCounts = (
      await query(
        `SELECT level,
                count(*) FILTER (WHERE type = 'add_sub')::int AS add_sub,
                count(*) FILTER (WHERE type = 'multiply')::int AS multiply,
                count(*) FILTER (WHERE type = 'divide')::int AS divide
           FROM questions GROUP BY level`,
      )
    ).rows;
    return { academy, students, levelCounts };
  },

  /** One assessment and the students picked for it. Null if not this academy's. */
  async find(academyId, id) {
    const row = (await query(`${LIST_SQL} AND t.id = $2`, [academyId, id])).rows[0];
    if (!row) return null;
    const extra = (await query(`SELECT counts_by_level FROM assessments WHERE id = $1`, [id])).rows[0];
    const students = (
      await query(
        `SELECT s.id, s.name, s.level FROM assessment_students x JOIN students s ON s.id = x.student_id
          WHERE x.assessment_id = $1 AND x.academy_id = $2 ORDER BY s.level, lower(s.name)`,
        [id, academyId],
      )
    ).rows;
    return { ...row, counts_by_level: extra.counts_by_level, students };
  },

  /**
   * Saves a draft (new when id is null). The plan must be running
   * (makeAssessment, D-26), the picked students must be the academy's own
   * active students, and a draft can only be changed while it is a draft.
   */
  async saveDraft(academyId, id, d, createdBy) {
    return inTransaction(async (client) => {
      const academy = await client.query(
        `SELECT name, status, plan_ends_at, login_paused_at FROM academies WHERE id = $1 FOR SHARE`,
        [academyId],
      );
      assertCan(academy.rows[0], 'makeAssessment');
      const ok = await client.query(
        `SELECT count(*)::int AS n FROM students
          WHERE academy_id = $1 AND status = 'active' AND id = ANY($2::bigint[])`,
        [academyId, d.studentIds],
      );
      if (ok.rows[0].n !== d.studentIds.length) {
        throw new AppError(400, 'INVALID', 'Pick active students of your academy.', 'studentIds');
      }
      let assessmentId = id;
      if (id == null) {
        const made = await client.query(
          `INSERT INTO assessments (academy_id, public_code, name, levels, time_limit_minutes, question_counts,
                                    counts_by_level, ends_at, created_by)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
          [
            academyId,
            makeCode(),
            d.name,
            d.levels,
            d.timeLimitMinutes,
            JSON.stringify(d.questionCounts),
            JSON.stringify(d.countsByLevel),
            d.endsAt,
            createdBy,
          ],
        );
        assessmentId = made.rows[0].id;
      } else {
        const { rows } = await client.query(
          `SELECT status FROM assessments WHERE id = $1 AND academy_id = $2 FOR UPDATE`,
          [id, academyId],
        );
        if (!rows[0]) throw new AppError(404, 'NOT_FOUND', 'No such assessment.');
        if (rows[0].status !== 'draft') {
          throw new AppError(
            409,
            'NOT_DRAFT',
            'This assessment has been sent, so it can no longer be changed.',
          );
        }
        await client.query(
          `UPDATE assessments SET name = $3, levels = $4, time_limit_minutes = $5, question_counts = $6,
                  counts_by_level = $7, ends_at = $8
            WHERE id = $1 AND academy_id = $2`,
          [
            id,
            academyId,
            d.name,
            d.levels,
            d.timeLimitMinutes,
            JSON.stringify(d.questionCounts),
            JSON.stringify(d.countsByLevel),
            d.endsAt,
          ],
        );
        await client.query(`DELETE FROM assessment_students WHERE assessment_id = $1`, [id]);
      }
      await client.query(
        `INSERT INTO assessment_students (assessment_id, student_id, academy_id)
         SELECT $1::bigint, unnest($2::bigint[]), $3::bigint`,
        [assessmentId, d.studentIds, academyId],
      );
      return Number(assessmentId);
    });
  },
};
