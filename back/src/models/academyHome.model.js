// AOS26: the database query behind the Academy app's Home tiles (app #6).
// Tests swap this function for a pretend one.

import { query } from '../config/db.js';

export const academyHomeStore = {
  /** The academy's plan facts and how many students hold a seat, or undefined. */
  async summaryRow(academyId) {
    const { rows } = await query(
      `SELECT a.id, a.name, a.status, a.plan_ends_at, a.student_limit, a.credits_total, a.credits_used,
              (SELECT count(*) FROM students s WHERE s.academy_id = a.id) AS students_used
         FROM academies a
        WHERE a.id = $1`,
      [academyId],
    );
    return rows[0];
  },
};
