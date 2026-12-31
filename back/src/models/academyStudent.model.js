// AOS26: the Academy app's student page queries that the website's student
// model doesn't have (app ticket #10). Tests swap these for pretend ones.

import { inTransaction, query } from '../config/db.js';
import { AppError } from '../utils/httpError.js';
import { moveLevels } from './levelMove.model.js';
import { pickStudents } from './student.model.js';

export const academyStudentStore = {
  /**
   * The student's certificates, newest first: from competitions (a released
   * result) and from promotions (#21). title is the competition's name or
   * "Promoted to Level N"; rank_in_level is only for competitions.
   */
  async certificates(studentId, academyId) {
    const { rows } = await query(
      `SELECT ce.id, ce.file_url, ce.created_at, c.name AS competition_name, ca.rank_in_level,
              r.level, NULL::smallint AS to_level
         FROM certificates ce
         JOIN competition_attempts ca ON ca.id = ce.competition_attempt_id
         JOIN registrations r ON r.id = ca.registration_id
         JOIN competitions c ON c.id = r.competition_id
        WHERE r.student_id = $1 AND r.academy_id = $2 AND c.status = 'results_released'
       UNION ALL
       SELECT ce.id, ce.file_url, ce.created_at, NULL, NULL, p.to_level, p.to_level
         FROM certificates ce
         JOIN promotions p ON p.id = ce.promotion_id
        WHERE p.student_id = $1 AND p.academy_id = $2
        ORDER BY created_at DESC, id DESC`,
      [studentId, academyId],
    );
    return rows;
  },

  /**
   * Change level (#12): one new level and one reason for one or many of the
   * academy's own students, each saved in the Level history. What this kind
   * of move does and doesn't do is in LEVEL_MOVES. An Archived student is refused by
   * name (AD-21), as every picker does; a student waiting for approval can
   * still be moved. Students already in that level are left as they are.
   * Returns { moved, tell } (moveLevels).
   */
  async changeLevel(academyId, studentIds, toLevel, reason) {
    return inTransaction((client) =>
      moveLevels(client, 'changeLevel', {
        academyId,
        pick: () =>
          pickStudents(client, {
            academyId,
            studentIds,
            statuses: ['active', 'waiting_approval'],
            invalid: new AppError(404, 'NOT_FOUND', 'No such student.'),
          }),
        toLevel: () => toLevel,
        reason,
      }),
    );
  },
};
