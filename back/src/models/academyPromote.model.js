// AOS26: Academy app Promote tab (app ticket #21). The academy's students
// with their marks, a Promote that moves each one up a level, and the log
// of messages sent to the academy's families. The system never promotes on
// its own (D-6): a promotion happens only when the academy presses Promote.
//
// Every query is fenced by academy_id, so one academy never sees or changes
// another's students.

import { inTransaction, query } from '../config/db.js';
import { AppError } from '../utils/httpError.js';
import { assertCan } from '../services/academy.standing.js';
import { refuseArchived } from './student.model.js';

export const TOP_LEVEL = 8;

/** A search word for ILIKE, with % and _ meaning themselves. */
function likeParam(text) {
  return `%${text.replace(/[\\%_]/g, (ch) => `\\${ch}`)}%`;
}

const LOG_ROWS = 200;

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
    const params = [academyId];
    const add = (v) => {
      params.push(v);
      return `$${params.length}`;
    };
    const testFence = f.assessmentIds?.length
      ? `AND t.assessment_id = ANY(${add(f.assessmentIds)}::bigint[])`
      : '';
    const where = [`s.academy_id = $1`, `s.status = 'active'`];
    if (f.level !== undefined) where.push(`s.level = ${add(f.level)}`);
    if (f.search) {
      const pattern = add(`%${f.search.replace(/[%_\\]/g, '\\$&')}%`);
      where.push(`(s.name ILIKE ${pattern} OR coalesce(s.roll_no, '') ILIKE ${pattern})`);
    }
    const having =
      f.minAccuracy !== undefined ? `HAVING avg(t.accuracy_percent) >= ${add(f.minAccuracy)}` : '';
    const { rows } = await query(
      `SELECT s.id, s.name, s.roll_no, s.level,
              round(avg(t.accuracy_percent), 2) AS avg_accuracy,
              round(avg(t.score) FILTER (WHERE paper.n > 0 AND t.score IS NOT NULL), 2) AS avg_score,
              round(avg(paper.n) FILTER (WHERE paper.n > 0 AND t.score IS NOT NULL), 2) AS avg_out_of,
              count(t.id)::int AS tests
         FROM students s
         LEFT JOIN attempts t
           ON t.student_id = s.id AND t.academy_id = s.academy_id
          AND t.status IN ('submitted', 'auto_submitted') AND t.accuracy_percent IS NOT NULL
          ${testFence}
         LEFT JOIN LATERAL (
           SELECT count(*)::int AS n FROM assessment_questions q
            WHERE q.assessment_id = t.assessment_id AND q.level = coalesce(t.level, s.level)
         ) paper ON t.id IS NOT NULL
        WHERE ${where.join(' AND ')}
        GROUP BY s.id
        ${having}
        ORDER BY s.level, lower(s.name), s.id
        LIMIT ${add(f.limit)}`,
      params,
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
   * Promote: each student moves up one level with the same reason, saved as
   * a Promotion with its certificate. The plan must be running (changeLevel,
   * D-26). A student at the top level stops the whole promote, so nobody is
   * half-done. Returns the students who moved, with their old and new level.
   */
  async promote(academyId, studentIds, reason) {
    return inTransaction(async (client) => {
      const academy = await client.query(
        `SELECT name, status, plan_ends_at, login_paused_at FROM academies WHERE id = $1 FOR SHARE`,
        [academyId],
      );
      assertCan(academy.rows[0], 'changeLevel');
      await refuseArchived(client, academyId, studentIds);
      const { rows } = await client.query(
        `SELECT id, name, level FROM students
          WHERE academy_id = $1 AND id = ANY($2::bigint[]) AND status = 'active'
          ORDER BY id FOR UPDATE`,
        [academyId, studentIds],
      );
      if (rows.length !== studentIds.length) throw new AppError(404, 'NOT_FOUND', 'No such student.');
      const atTop = rows.filter((s) => Number(s.level) >= TOP_LEVEL);
      if (atTop.length) {
        throw new AppError(
          409,
          'TOP_LEVEL',
          `${atTop.map((s) => s.name).join(', ')} ${atTop.length === 1 ? 'is' : 'are'} already at Level ${TOP_LEVEL}, the top level.`,
          'studentIds',
          { studentIds: atTop.map((s) => Number(s.id)) },
        );
      }
      const moved = [];
      for (const s of rows) {
        const from = Number(s.level);
        const promotion = await client.query(
          `INSERT INTO promotions (student_id, academy_id, from_level, to_level, note)
           VALUES ($1, $2, $3, $4, $5) RETURNING id`,
          [s.id, academyId, from, from + 1, reason],
        );
        await client.query(`INSERT INTO certificates (promotion_id) VALUES ($1)`, [promotion.rows[0].id]);
        moved.push({ id: Number(s.id), name: s.name, fromLevel: from, toLevel: from + 1 });
      }
      await client.query(
        `UPDATE students SET level = level + 1, updated_at = now() WHERE academy_id = $1 AND id = ANY($2::bigint[])`,
        [academyId, studentIds],
      );
      return moved;
    });
  },

  /**
   * Messages sent to this academy's families (rows that name a student),
   * newest first. An in-app row (#98) carries its inbox entry's seen_at.
   * f = { search?, triggers?: string[], studentId? }
   * search matches the student's name or what the message was about (the
   * test name); triggers are the codes whose words match the search, worked
   * out by the controller from the same words the rows show.
   */
  async familyMessages(academyId, f = {}) {
    const params = [academyId];
    const where = ['n.academy_id = $1'];
    if (f.studentId) {
      params.push(f.studentId);
      where.push(`n.student_id = $${params.length}`);
    }
    if (f.search) {
      params.push(likeParam(f.search));
      const like = `$${params.length}`;
      params.push(f.triggers ?? []);
      where.push(
        `(s.name ILIKE ${like} OR n.about ILIKE ${like} OR n.trigger = ANY($${params.length}::text[]))`,
      );
    }
    const { rows } = await query(
      `SELECT n.id, n.student_id, s.name AS student_name, n.trigger, n.channel, n.recipient,
              n.about, n.status, n.error, n.created_at, n.sent_at, i.seen_at
         FROM notification_logs n
         JOIN students s ON s.id = n.student_id AND s.academy_id = n.academy_id
         LEFT JOIN inbox_entries i ON i.notification_log_id = n.id
        WHERE ${where.join(' AND ')}
        ORDER BY n.created_at DESC, n.id DESC
        LIMIT ${LOG_ROWS}`,
      params,
    );
    return rows;
  },
};
