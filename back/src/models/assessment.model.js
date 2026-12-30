// AOS26: the owner's read-only view of one academy's assessments (M04,
// academy detail > Assessments tab). Every query filters by academy_id too,
// so an assessment id from another academy finds nothing (multi-tenant rule).

import { query } from '../config/db.js';
import { listFilter } from '../utils/listFilter.js';
import { orderBySql, textColumn } from '../utils/sort.js';
import {
  accuracySql,
  levelSatSql,
  paperLengthSql,
  sharedPaperLengthSql,
} from '../services/attempt.result.js';
import { HANDED_IN_SQL } from '../services/assessment.attempt.js';

// "Conducted" = sent to students (open now, or closed). Drafts are left out.
// out_of: questions per paper, null when the levels' papers differ in length.
const ASSESSMENT_SQL = `
  SELECT t.id, t.public_code, t.name, t.status, t.sent_at, t.closed_at, t.levels,
         t.time_limit_minutes, t.ends_at,
         ${sharedPaperLengthSql('t')} AS out_of,
         count(at.id) FILTER (WHERE at.status IN ${HANDED_IN_SQL}) AS students_took,
         count(at.id) AS students_assigned,
         round(avg(at.score) FILTER (WHERE at.status IN ${HANDED_IN_SQL}), 1) AS average_score
    FROM assessments t
    LEFT JOIN attempts at ON at.assessment_id = t.id AND at.academy_id = t.academy_id
   WHERE t.academy_id = $1 AND t.status <> 'draft'`;

// Every academy's assessments, for the owner's Assessments page.
const ALL_SQL = `
  SELECT t.id, t.academy_id, a.name AS academy_name, t.public_code, t.name, t.status, t.sent_at,
         t.closed_at, t.levels,
         ${sharedPaperLengthSql('t')} AS out_of,
         count(at.id) FILTER (WHERE at.status IN ${HANDED_IN_SQL}) AS students_took,
         count(at.id) AS students_assigned,
         round(avg(at.score) FILTER (WHERE at.status IN ${HANDED_IN_SQL}), 1) AS average_score
    FROM assessments t
    JOIN academies a ON a.id = t.academy_id
    LEFT JOIN attempts at ON at.assessment_id = t.id AND at.academy_id = t.academy_id`;

// Columns of the Assessments table that sort (keys match the website's columns).
// took and average are the SELECT's own names, which ORDER BY may use.
const SORT_COLUMNS = {
  name: textColumn('lower(t.name)'),
  academy: textColumn('lower(a.name)'),
  date: 't.sent_at',
  took: 'students_took',
  average: 'average_score',
  status: textColumn('t.status'),
};

export const assessmentStore = {
  /** f = { search, academyId, status, sort, limit, offset } -> { rows, total } */
  async listAll(f = {}) {
    const filter = listFilter();
    filter.add(`t.status <> 'draft'`);
    filter.search(f.search, ['t.name', 't.public_code', 'a.name']);
    filter.is('t.academy_id', f.academyId);
    filter.is('t.status', f.status);
    const total = await query(
      `SELECT count(*)::int AS n FROM assessments t JOIN academies a ON a.id = t.academy_id ${filter.where()}`,
      filter.params,
    );
    const { rows } = await query(
      `${ALL_SQL} ${filter.where()} GROUP BY t.id, a.name
        ORDER BY ${orderBySql(f.sort, SORT_COLUMNS, 't.sent_at DESC NULLS LAST, t.id DESC', 't.id DESC')}
        LIMIT ${f.limit ?? 25} OFFSET ${f.offset ?? 0}`,
      filter.params,
    );
    return { rows, total: total.rows[0].n };
  },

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

  /** Every student it was sent to, with their marks if they took it (services/assessment.results.js). */
  async attempts(academyId, assessmentId) {
    const { rows } = await query(
      `SELECT at.id, at.student_id, s.name, s.roll_no, ${levelSatSql('at', 's')} AS level,
              ${paperLengthSql('at', 's')} AS out_of, ${accuracySql('at', 's')} AS accuracy_percent,
              at.status, at.score, at.time_taken_seconds, at.submitted_at
         FROM attempts at
         JOIN students s ON s.id = at.student_id
        WHERE at.academy_id = $1 AND at.assessment_id = $2
        ORDER BY lower(s.name), s.id`,
      [academyId, assessmentId],
    );
    return rows;
  },
};
