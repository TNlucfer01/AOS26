// AOS26: a student's place in a running assessment: the attempt, and the credit
// held for it. Its own file, because both the assessment (remove a student) and the
// student (archive) give a place back.

import { giveBackHeld } from './credits.model.js';

/**
 * Takes a student who hasn't started out of a running assessment: their
 * attempt and their place go, and the credit held for them comes back
 * (remove after Send, app #20; archive, #93). The caller has locked the
 * academy and checked the attempt is still 'assigned'. Returns how many
 * credits came back.
 */
export async function dropNotStartedAttempt(client, { attemptId, assessmentId, academyId, studentId }) {
  const { rows } = await client.query(`DELETE FROM attempts WHERE id = $1 RETURNING credit_settled`, [
    attemptId,
  ]);
  await client.query(
    `DELETE FROM assessment_students WHERE assessment_id = $1 AND academy_id = $2 AND student_id = $3`,
    [assessmentId, academyId, studentId],
  );
  return giveBackHeld(client, { academyId, assessmentId, settled: rows[0]?.credit_settled });
}
