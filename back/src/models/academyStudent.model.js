// AOS26: the Academy app's student page queries that the website's student
// model doesn't have (app ticket #10). Tests swap these for pretend ones.

import { query } from '../config/db.js';

export const academyStudentStore = {
  /**
   * The student's certificates, newest first. Today these come from
   * competitions (a released result); promotion certificates join this list
   * with the Promote tab (#21).
   */
  async certificates(studentId, academyId) {
    const { rows } = await query(
      `SELECT ce.id, ce.file_url, ce.created_at, c.name AS competition_name, ca.rank_in_level, r.level
         FROM certificates ce
         JOIN competition_attempts ca ON ca.id = ce.competition_attempt_id
         JOIN registrations r ON r.id = ca.registration_id
         JOIN competitions c ON c.id = r.competition_id
        WHERE r.student_id = $1 AND r.academy_id = $2
        ORDER BY ce.created_at DESC, ce.id DESC`,
      [studentId, academyId],
    );
    return rows;
  },
};
