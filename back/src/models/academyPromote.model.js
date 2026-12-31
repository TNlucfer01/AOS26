// AOS26: Academy app Promote tab (app ticket #21). The academy's students
// with their marks and a Promote that moves each one up a level (the log of
// messages sent to families is notificationStore.familyMessages). The system
// never promotes on its own (D-6): a promotion happens only when the academy
// presses Promote.
//
// Every query is fenced by academy_id, so one academy never sees or changes
// another's students.

import { inTransaction, query } from '../config/db.js';
import { AppError } from '../utils/httpError.js';
import { listFilter } from '../utils/listFilter.js';
import { assertCan } from '../services/academy.standing.js';
import { accuracySql, levelSatSql } from '../services/attempt.result.js';
import { HANDED_IN_SQL } from '../services/assessment.attempt.js';
import { levelName } from '../services/question.rules.js';
import { moveLevels } from './levelMove.model.js';
import { pickStudents } from './student.model.js';

export const TOP_LEVEL = 8;

export const academyPromoteStore = {
  /**
   * The academy's approved students with their average marks (accuracy %)
   * and how many tests that average covers. Only submitted tests count.
   * avg_score / avg_out_of are the same tests as marks out of the paper
   * (A-13: "avg 46/50"); a paper's length is its questions at the level the
   * student sat it. Tests whose paper can't be found (no questions saved)
   * are left out of that pair, so the two always cover the same tests.
   * f = { level?, assessmentIds?: number[], minAccuracy?: number, limit }
   * assessmentIds narrows the average to those tests; minAccuracy keeps
   * students whose average is at least that (students with no tests drop
   * out once minAccuracy is set).
   */
  async list(academyId, f) {
    const filter = listFilter();
    const testFence = f.assessmentIds?.length
      ? `AND t.assessment_id = ANY(${filter.place(f.assessmentIds)}::bigint[])`
      : '';
    filter.is('s.academy_id', academyId);
    filter.add(`s.status = 'active'`);
    filter.is('s.level', f.level);
    filter.search(f.search, ['s.name', 's.roll_no']);
    const having =
      f.minAccuracy !== undefined
        ? // + 0.005, as in shownPercent(): whoever shows 80% is in "80% and up"
          `HAVING avg(${accuracySql('t', 's')}) + 0.005 >= ${filter.place(f.minAccuracy)}`
        : '';
    const { rows } = await query(
      `SELECT s.id, s.name, s.roll_no, s.level,
              avg(${accuracySql('t', 's')}) AS avg_accuracy,
              round(avg(t.score) FILTER (WHERE paper.n > 0 AND t.score IS NOT NULL), 2) AS avg_score,
              round(avg(paper.n) FILTER (WHERE paper.n > 0 AND t.score IS NOT NULL), 2) AS avg_out_of,
              count(t.id)::int AS tests
         FROM students s
         LEFT JOIN attempts t
           ON t.student_id = s.id AND t.academy_id = s.academy_id
          AND t.status IN ${HANDED_IN_SQL} AND ${accuracySql('t', 's')} IS NOT NULL
          ${testFence}
         LEFT JOIN LATERAL (
           SELECT count(*)::int AS n FROM assessment_questions q
            WHERE q.assessment_id = t.assessment_id AND q.level = ${levelSatSql('t', 's')}
         ) paper ON t.id IS NOT NULL
        ${filter.where()}
        GROUP BY s.id
        ${having}
        ORDER BY s.level, lower(s.name), s.id
        LIMIT ${filter.place(f.limit)}`,
      filter.params,
    );
    return rows;
  },

  /**
   * Who an announcement reaches (#129): the academy's active students, or one
   * level's. The plan must be running (sendAnnouncement, D-26).
   */
  async announcementAudience(academyId, level) {
    const found = await query(
      `SELECT name, status, plan_ends_at, login_paused_at FROM academies WHERE id = $1`,
      [academyId],
    );
    assertCan(found.rows[0], 'sendAnnouncement');
    const params = [academyId];
    if (level !== undefined) params.push(level);
    const { rows } = await query(
      `SELECT id, name FROM students
        WHERE academy_id = $1 AND status = 'active' ${level === undefined ? '' : 'AND level = $2'}
        ORDER BY id`,
      params,
    );
    return rows;
  },

  /** The tests the Tests filter offers: the academy's sent or closed ones. */
  async tests(academyId) {
    const { rows } = await query(
      `SELECT id, name, levels, sent_at FROM assessments
        WHERE academy_id = $1 AND status IN ('sent', 'closed')
        ORDER BY sent_at DESC NULLS LAST, id DESC
        LIMIT 100`,
      [academyId],
    );
    return rows;
  },

  /**
   * Promote: each student moves up one level with the same reason, with a
   * certificate (LEVEL_MOVES says what else). A student at the top level stops
   * the whole promote, so nobody is half-done, and so does one who is no
   * longer in the Level the app showed (fromLevels, by student id). Returns the
   * students who moved, with their old and new level.
   */
  async promote(academyId, studentIds, reason, fromLevels = {}) {
    return inTransaction((client) =>
      moveLevels(client, 'promote', {
        academyId,
        pick: async () => {
          const rows = await pickStudents(client, {
            academyId,
            studentIds,
            invalid: new AppError(404, 'NOT_FOUND', 'No such student.'),
          });
          assertNotMoved(rows, fromLevels);
          assertNotAtTop(rows);
          await assertNotJustPromoted(client, rows);
          return rows;
        },
        toLevel: (s) => Number(s.level) + 1,
        reason,
      }),
    );
  },
};

/**
 * Refuses a Promote sent twice (two phones, or a second try after the app gave
 * up waiting), which would move a student up two Levels. Call it with the
 * students locked. Only Promote saves a certificate, so another kind of move
 * doesn't count, and after Undo the student is no longer in that Level.
 * shortcut: a repeat is one within 2 minutes (the app waits 1 for an answer);
 * for any later one, the app must send the Level it showed.
 */
async function assertNotJustPromoted(client, students) {
  const { rows } = await client.query(
    `SELECT DISTINCT s.id, s.name
       FROM students s
       JOIN promotions p ON p.student_id = s.id AND p.to_level = s.level
       JOIN certificates ce ON ce.promotion_id = p.id
      WHERE s.id = ANY($1::bigint[]) AND p.created_at > now() - interval '2 minutes'
      ORDER BY s.name, s.id`,
    [students.map((s) => s.id)],
  );
  if (!rows.length) return;
  throw new AppError(
    409,
    'JUST_PROMOTED',
    `${rows.map((s) => s.name).join(', ')} ${rows.length === 1 ? 'was' : 'were'} promoted a moment ago, so nobody was moved now. To move up one more level, use Change level.`,
    'studentIds',
    { studentIds: rows.map((s) => Number(s.id)) },
  );
}

function assertNotAtTop(students) {
  const atTop = students.filter((s) => Number(s.level) >= TOP_LEVEL);
  if (!atTop.length) return;
  throw new AppError(
    409,
    'TOP_LEVEL',
    `${atTop.map((s) => s.name).join(', ')} ${atTop.length === 1 ? 'is' : 'are'} already at Level ${TOP_LEVEL}, the top level.`,
    'studentIds',
    { studentIds: atTop.map((s) => Number(s.id)) },
  );
}

/** Two promotes at the same moment: the second one waits for the lock, then stops here. */
function assertNotMoved(students, fromLevels) {
  const moved = students.filter((s) => (fromLevels[s.id] ?? Number(s.level)) !== Number(s.level));
  if (!moved.length) return;
  throw new AppError(
    409,
    'LEVEL_CHANGED',
    `${moved.map((s) => `${s.name} is now in ${levelName(Number(s.level))}`).join(', ')}. Check the list and promote again.`,
    null,
    { studentIds: moved.map((s) => Number(s.id)) },
  );
}
