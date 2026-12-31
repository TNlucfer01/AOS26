// AOS26: an academy's student groups (D-96), such as "Saturday 4 pm": who is in
// them, and the tests that say how each one is doing. A student is in one group
// or none. Every row is the academy's own.

import { inTransaction, query } from '../config/db.js';
import { HANDED_IN_SQL } from '../services/assessment.attempt.js';
import { accuracySql } from '../services/attempt.result.js';
import { AppError } from '../utils/httpError.js';
import { pickStudents } from './student.model.js';

const noGroup = () => new AppError(404, 'NOT_FOUND', 'No such group.');
const noStudent = () => new AppError(404, 'NOT_FOUND', 'No such student.');

/** Two groups of one academy can't share a name, whatever the capitals. */
function explainName(err) {
  if (err.code === '23505' && err.constraint === 'student_groups_name_unique') {
    throw new AppError(409, 'DUPLICATE', 'You already have a group with this name.', 'name');
  }
  throw err;
}

/** Locks these students of the academy; refused when one can't be in a group. */
const lockStudents = (client, academyId, studentIds) =>
  pickStudents(client, {
    academyId,
    studentIds,
    statuses: ['active', 'waiting_approval'],
    invalid: noStudent(),
  });

/** Puts exactly these students in the group. Inactive ones that were in it stay: nobody could see or tick them. */
async function setMembers(client, academyId, groupId, studentIds) {
  await lockStudents(client, academyId, studentIds);
  await client.query(
    `UPDATE students SET group_id = CASE WHEN id = ANY($3::bigint[]) THEN $2::bigint END
      WHERE academy_id = $1 AND status <> 'archived'
        AND (id = ANY($3::bigint[]) OR group_id = $2)`,
    [academyId, groupId, studentIds],
  );
}

/** Moves only these: in from wherever they are now, and out only while still in this group. */
async function changeMembers(client, academyId, groupId, { add, remove }) {
  await lockStudents(client, academyId, add);
  await client.query(
    `UPDATE students SET group_id = CASE WHEN id = ANY($3::bigint[]) THEN $2::bigint END
      WHERE academy_id = $1 AND status <> 'archived'
        AND (id = ANY($3::bigint[]) OR (id = ANY($4::bigint[]) AND group_id = $2))`,
    [academyId, groupId, add, remove],
  );
}

export const studentGroupStore = {
  async list(academyId) {
    const { rows } = await query(
      'SELECT id, name FROM student_groups WHERE academy_id = $1 ORDER BY lower(name), id',
      [academyId],
    );
    return rows;
  },

  /** Every student who can be in a group, with the one they are in. */
  async students(academyId) {
    const { rows } = await query(
      `SELECT id, name, roll_no, level, status, group_id FROM students
        WHERE academy_id = $1 AND status <> 'archived'
        ORDER BY lower(name), id`,
      [academyId],
    );
    return rows;
  },

  /**
   * The tests of the last `days` days of every student in a group: handed in,
   * with the accuracy, or Missed. One still open says nothing yet.
   */
  async tests(academyId, days) {
    const { rows } = await query(
      `SELECT * FROM (
         SELECT s.id AS student_id, s.group_id, at.status IN ${HANDED_IN_SQL} AS taken,
                CASE WHEN at.status IN ${HANDED_IN_SQL} THEN ${accuracySql('at', 's')} END AS accuracy,
                CASE WHEN at.status IN ${HANDED_IN_SQL} THEN at.submitted_at
                     ELSE coalesce(t.closed_at, t.ends_at) END AS happened_at
           FROM students s
           JOIN attempts at ON at.student_id = s.id AND at.academy_id = s.academy_id
           JOIN assessments t ON t.id = at.assessment_id
          WHERE s.academy_id = $1 AND s.group_id IS NOT NULL AND s.status <> 'archived'
            AND (at.status IN ${HANDED_IN_SQL} OR (t.status = 'closed' AND at.status = 'assigned'))) x
        WHERE x.happened_at >= now() - make_interval(days => $2)`,
      [academyId, days],
    );
    return rows;
  },

  async create(academyId, { name, studentIds }) {
    return inTransaction(async (client) => {
      const { rows } = await client.query(
        'INSERT INTO student_groups (academy_id, name) VALUES ($1, $2) RETURNING id, name',
        [academyId, name],
      );
      await setMembers(client, academyId, rows[0].id, studentIds);
      return rows[0];
    }).catch(explainName);
  },

  /** The new name, and the students who go in and out (or exactly `studentIds`, from an older app). */
  async update(academyId, id, { name, studentIds, add, remove }) {
    return inTransaction(async (client) => {
      const { rows } = await client.query(
        `UPDATE student_groups SET name = $3, updated_at = now()
          WHERE id = $2 AND academy_id = $1 RETURNING id, name`,
        [academyId, id, name],
      );
      if (!rows[0]) throw noGroup();
      if (studentIds) await setMembers(client, academyId, id, studentIds);
      else await changeMembers(client, academyId, id, { add, remove });
      return rows[0];
    }).catch(explainName);
  },

  /** Its students, their tests and their marks stay. */
  async remove(academyId, id) {
    const { rowCount } = await query('DELETE FROM student_groups WHERE id = $2 AND academy_id = $1', [
      academyId,
      id,
    ]);
    if (!rowCount) throw noGroup();
  },

  /** Moves one student to a group of the same academy, or out of theirs (null). */
  async moveStudent(academyId, studentId, groupId) {
    await inTransaction(async (client) => {
      if (groupId !== null) {
        const { rows } = await client.query(
          'SELECT id FROM student_groups WHERE id = $2 AND academy_id = $1 FOR SHARE',
          [academyId, groupId],
        );
        if (!rows[0]) throw noGroup();
      }
      await pickStudents(client, {
        academyId,
        studentIds: [studentId],
        statuses: ['active', 'waiting_approval'],
        invalid: noStudent(),
      });
      await client.query('UPDATE students SET group_id = $2 WHERE id = $1', [studentId, groupId]);
    });
  },
};
