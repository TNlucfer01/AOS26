// AOS26: students (M07). The owner can see and change every academy's
// students; each academy will manage its own from the Academy app later.
//
// Delete is a real delete (12 Dec), but only for a student with no assessment
// attempts and no competition registrations (ticket #37, D-72); the rule lives
// in services/student.lifecycle.js. Their level history goes with them. The
// message log keeps its rows, with the student link emptied.

import { inTransaction, query } from '../config/db.js';
import { AppError } from '../utils/httpError.js';
import { lockAcademyFor } from '../services/academy.standing.js';
import { accuracySql, paperLengthSql } from '../services/attempt.result.js';
import { HANDED_IN_SQL } from '../services/academy.assessment.js';
import { moveLevels } from './levelMove.model.js';
import { orderBySql, textColumn } from '../utils/sort.js';

const LIST_SQL = `
  SELECT s.id, s.academy_id, a.name AS academy_name, s.name, s.father_name, s.mother_name,
         s.parent_phone, s.whatsapp, s.email, s.level, s.roll_no, s.login_username,
         s.password_hash IS NOT NULL AS has_login, s.status, s.archived_at, s.created_at, s.updated_at
    FROM students s
    JOIN academies a ON a.id = s.academy_id`;

// Columns of the Students table that sort (keys match the website's columns).
const SORT_COLUMNS = {
  name: textColumn('lower(s.name)'),
  academy: textColumn('lower(a.name)'),
  father: textColumn('lower(s.father_name)'),
  mother: textColumn('lower(s.mother_name)'),
  phone: textColumn('s.parent_phone'),
  whatsapp: textColumn('s.whatsapp'),
  level: 's.level',
  email: textColumn('lower(s.email)'),
};

function likeParam(text) {
  return `%${text.replace(/[\\%_]/g, (ch) => `\\${ch}`)}%`;
}

/**
 * SQL that is true for a student who holds a place in the student limit:
 * everyone but an Archived student (AD-21). Every count of "students used"
 * uses this, so the limit, the Home tile and the reminders agree.
 */
export function holdsSeatSql(alias = 's') {
  return `${alias}.status <> 'archived'`;
}

const PICKED_COLUMNS = `id, academy_id, name, level, status, roll_no, email, whatsapp, parent_phone`;

/**
 * The Student picker (Academy app #94, AD-21): every screen that picks
 * students (a draft, add after Send, Promote, Change level, Register students)
 * calls this inside its transaction, so the rule lives once:
 *  - an Archived student is refused by name (409 STUDENT_ARCHIVED), so a
 *    picker that was out of date gets a reason and not just "pick active
 *    students";
 *  - any other id that isn't a pickable student is refused with the caller's
 *    own `invalid` error (each screen keeps its words).
 * Returns the picked rows locked FOR UPDATE, in id order (one lock order for
 * every caller, after the academy row, as archive does).
 *
 * academyId null picks across academies (the owner registering students for
 * a competition); otherwise only this academy's students count, and another
 * academy's Archived student is never named. `statuses` are the statuses a
 * caller may pick; Archived is never one of them.
 * @param {{ query: Function }} client a client inside the caller's transaction
 * @param {{ academyId: number|null, studentIds: number[], invalid: AppError, statuses?: string[] }} pick
 */
export async function pickStudents(client, { academyId, studentIds, invalid, statuses = ['active'] }) {
  const ids = studentIds ?? [];
  const { rows } = await client.query(
    `SELECT ${PICKED_COLUMNS} FROM students
      WHERE id = ANY($1::bigint[]) AND ($2::bigint IS NULL OR academy_id = $2)
      ORDER BY id FOR UPDATE`,
    [ids, academyId ?? null],
  );
  const archived = rows.filter((r) => r.status === 'archived');
  if (archived.length) throw archivedRefusal(archived);
  const picked = rows.filter((r) => statuses.includes(r.status));
  if (picked.length !== ids.length) throw invalid;
  return picked;
}

/** The STUDENT_ARCHIVED refusal (#94) for these Archived students ({ id, name }). */
export function archivedRefusal(rows) {
  const sorted = [...rows].sort((a, b) => a.name.localeCompare(b.name) || Number(a.id) - Number(b.id));
  const names = sorted.map((r) => r.name);
  const who =
    names.length === 1 ? `${names[0]} is` : `${names.slice(0, -1).join(', ')} and ${names.at(-1)} are`;
  return new AppError(
    409,
    'STUDENT_ARCHIVED',
    `${who} archived. Unarchive them first to pick them.`,
    'studentIds',
    { studentIds: sorted.map((r) => Number(r.id)) },
  );
}

/** Locks the academy row, then checks its plan is running (D-26) and there is a free seat. */
async function assertSeat(client, academyId) {
  const a = await lockAcademyFor(client, academyId, {
    action: 'addStudent',
    field: 'academyId',
    columns: [
      'a.student_limit',
      `(SELECT count(*)::int FROM students s WHERE s.academy_id = a.id AND ${holdsSeatSql('s')}) AS used`,
    ],
    missing: () => new AppError(400, 'REQUIRED', 'Choose an academy.', 'academyId'),
  });
  if (a.used >= a.student_limit) {
    throw new AppError(
      409,
      'STUDENT_LIMIT',
      `This academy has used all ${a.student_limit} student places. Raise the limit or change package first.`,
      'academyId',
    );
  }
}

export const studentStore = {
  /**
   * f = { search, academyId, level, status, hideArchived, sort, limit, offset } -> { rows, total }
   * hideArchived leaves Archived students out when no status is chosen (the
   * Academy app's Students list shows them only under the Archived chip).
   */
  async list(f = {}) {
    const where = [];
    const params = [];
    const add = (sql, value) => {
      params.push(value);
      where.push(sql.replaceAll('?', `$${params.length}`));
    };
    if (f.search) {
      add(
        `(s.name ILIKE ? OR s.father_name ILIKE ? OR s.mother_name ILIKE ? OR s.parent_phone ILIKE ?
          OR s.whatsapp ILIKE ? OR s.email ILIKE ? OR s.roll_no ILIKE ?)`,
        likeParam(f.search),
      );
    }
    if (f.academyId) add('s.academy_id = ?', f.academyId);
    if (f.level !== undefined) add('s.level = ?', f.level);
    if (f.status) add('s.status = ?', f.status);
    else if (f.hideArchived) where.push(holdsSeatSql('s'));
    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const total = await query(`SELECT count(*)::int AS n FROM students s ${whereSql}`, params);
    const { rows } = await query(
      `${LIST_SQL} ${whereSql} ORDER BY ${orderBySql(f.sort, SORT_COLUMNS, 'lower(s.name), s.id', 's.id')} LIMIT ${f.limit ?? 5000} OFFSET ${f.offset ?? 0}`,
      params,
    );
    return { rows, total: total.rows[0].n };
  },

  /** How many of the academy's students are in each status, e.g. { active: 80, waiting_approval: 2 }. */
  async countByStatus(academyId) {
    const { rows } = await query(
      `SELECT status, count(*)::int AS n FROM students WHERE academy_id = $1 GROUP BY status`,
      [academyId],
    );
    return Object.fromEntries(rows.map((r) => [r.status, r.n]));
  },

  /** How many students the academy has at each level, archived left out (#126). */
  async countByLevel(academyId) {
    const { rows } = await query(
      `SELECT level, count(*)::int AS n FROM students
        WHERE academy_id = $1 AND status <> 'archived' GROUP BY level`,
      [academyId],
    );
    return Object.fromEntries(rows.map((r) => [Number(r.level), r.n]));
  },

  async findById(id) {
    return (await query(`${LIST_SQL} WHERE s.id = $1`, [id])).rows[0];
  },

  /** s = { academyId, name, fatherName, motherName, parentPhone, whatsapp, email, level } */
  async create(s) {
    const id = await inTransaction(async (client) => {
      await assertSeat(client, s.academyId);
      // roll_no must be filled in on insert; it becomes AB + (10000 + id)
      // right after, once the id is known. It is also the login username.
      const { rows } = await client.query(
        `INSERT INTO students (academy_id, name, father_name, mother_name, parent_phone, whatsapp,
                               email, level, roll_no, status)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'new-' || gen_random_uuid(), 'waiting_approval')
         RETURNING id`,
        [s.academyId, s.name, s.fatherName, s.motherName, s.parentPhone, s.whatsapp, s.email, s.level],
      );
      await client.query(
        `UPDATE students SET roll_no = 'AB' || (10000 + id), login_username = 'AB' || (10000 + id)
          WHERE id = $1`,
        [rows[0].id],
      );
      return rows[0].id;
    });
    return this.findById(id);
  },

  /**
   * Edit a student. The Level goes through moveLevels, so who moved when is
   * in the Level history. On the website that is a correction, not a
   * Promotion (D-86); the Academy app's edit never changes the Level.
   */
  async update(id, s, ownerNote = null) {
    await inTransaction(async (client) => {
      const { rows } = await client.query(
        `SELECT id, name, academy_id, level FROM students WHERE id = $1 FOR UPDATE`,
        [id],
      );
      if (!rows[0]) throw new AppError(404, 'NOT_FOUND', 'No such student.');
      await client.query(
        `UPDATE students
            SET name = $2, father_name = $3, mother_name = $4, parent_phone = $5, whatsapp = $6,
                email = $7, updated_at = now()
          WHERE id = $1`,
        [id, s.name, s.fatherName, s.motherName, s.parentPhone, s.whatsapp, s.email],
      );
      await moveLevels(client, 'ownerEdit', {
        academyId: rows[0].academy_id,
        pick: () => rows,
        toLevel: () => s.level,
        reason: ownerNote ?? 'Changed by Markitech',
      });
    });
    return this.findById(id);
  },

  /**
   * Approves a waiting student: with the student locked, checks the status and
   * asks the Academy standing module (D-70), then saves the status and the new
   * login together (D-72).
   */
  async approve(id, login) {
    await inTransaction(async (client) => {
      const { rows } = await client.query(
        `SELECT academy_id, status FROM students WHERE id = $1 FOR UPDATE`,
        [id],
      );
      const s = rows[0];
      if (!s) throw new AppError(404, 'NOT_FOUND', 'No such student.');
      if (s.status !== 'waiting_approval') {
        throw new AppError(409, 'INVALID_STATUS', `Cannot change student from ${s.status} to active.`);
      }
      await lockAcademyFor(client, s.academy_id, { action: 'approveStudent', lock: 'share' });
      await client.query(
        `UPDATE students
            SET status = 'active', login_username = $2, password_hash = $3, password_changed_at = now(),
                failed_logins = 0, locked_until = NULL, updated_at = now()
          WHERE id = $1`,
        [id, login.username, login.passwordHash],
      );
    });
    return this.findById(id);
  },

  async levelHistory(id) {
    return (
      await query(
        `SELECT id, from_level, to_level, note, created_at FROM promotions
          WHERE student_id = $1 ORDER BY created_at DESC, id DESC`,
        [id],
      )
    ).rows;
  },

  /**
   * S-14 portfolio: every assessment the student finished, oldest first (the
   * growth graph reads left to right). out_of is the questions on their own paper.
   */
  async results(id) {
    return (
      await query(
        `SELECT at.id, at.assessment_id, t.name AS assessment_name, t.public_code, t.levels,
                at.status, at.score, ${accuracySql('at', 's')} AS accuracy_percent, at.time_taken_seconds,
                coalesce(at.submitted_at, at.started_at, at.created_at) AS taken_at,
                at.level, ${paperLengthSql('at', 's')} AS out_of
           FROM attempts at
           JOIN students s ON s.id = at.student_id
           JOIN assessments t ON t.id = at.assessment_id AND t.academy_id = at.academy_id
          WHERE at.student_id = $1 AND at.status IN ${HANDED_IN_SQL}
          ORDER BY coalesce(at.submitted_at, at.started_at, at.created_at), at.id`,
        [id],
      )
    ).rows;
  },

  /** What a delete would remove, so the dialog can say it (risk 5 in the plan). */
  async deleteCounts(id) {
    const { rows } = await query(
      `SELECT (SELECT count(*)::int FROM attempts WHERE student_id = $1
                 AND status IN ${HANDED_IN_SQL}) AS results,
              (SELECT count(*)::int FROM attempts WHERE student_id = $1
                 AND status NOT IN ${HANDED_IN_SQL}) AS open_assessments,
              (SELECT count(*)::int FROM registrations WHERE student_id = $1) AS competition_entries,
              (SELECT count(*)::int FROM promotions WHERE student_id = $1) AS level_changes`,
      [id],
    );
    return rows[0];
  },

  /** A new login. password_changed_at logs out every phone that used the old one. */
  async setLogin(id, login) {
    await query(
      `UPDATE students
          SET login_username = $2, password_hash = $3, password_changed_at = now(),
              failed_logins = 0, locked_until = NULL, updated_at = now()
        WHERE id = $1`,
      [id, login.username, login.passwordHash],
    );
  },

  /** What the delete rule needs to know (services/student.lifecycle.js). */
  async deleteHistory(id, run = query) {
    const { rows } = await run(
      `SELECT EXISTS (SELECT 1 FROM attempts WHERE student_id = $1) AS "hasAttempts",
              EXISTS (SELECT 1 FROM registrations WHERE student_id = $1) AS "hasRegistrations"`,
      [id],
    );
    return rows[0];
  },

  /**
   * Deletes the student if `decide(history)` allows it (the lifecycle's
   * canDelete), with the student locked so nothing slips in between.
   */
  async remove(id, decide) {
    return inTransaction(async (client) => {
      const { rows } = await client.query(`SELECT id FROM students WHERE id = $1 FOR UPDATE`, [id]);
      if (!rows[0]) throw new AppError(404, 'NOT_FOUND', 'No such student.');
      const decision = decide(await this.deleteHistory(id, (sql, p) => client.query(sql, p)));
      if (!decision.ok) throw new AppError(409, decision.code, decision.reason);
      // notification_logs.student_id empties itself (ON DELETE SET NULL).
      await client.query(`DELETE FROM promotions WHERE student_id = $1`, [id]);
      const { rowCount } = await client.query(`DELETE FROM students WHERE id = $1`, [id]);
      return rowCount > 0;
    });
  },

  /**
   * What the archive rule needs to know (services/student.lifecycle.js):
   * the status, and whether anything is in progress: an attempt on a running
   * assessment, or a registration whose competition results aren't out.
   */
  async archiveFacts(id, run = query) {
    // #93: tests not started and unpaid competition entries don't block an
    // archive (archive drops them); only a paid place whose results aren't
    // out yet does, so a paid result is never lost.
    const { rows } = await run(
      `SELECT s.name, s.status,
              (SELECT c.name FROM registrations r JOIN competitions c ON c.id = r.competition_id
                WHERE r.student_id = s.id AND r.paid AND c.status <> 'results_released'
                ORDER BY c.id LIMIT 1) AS "paidCompetition"
         FROM students s WHERE s.id = $1`,
      [id],
    );
    return rows[0];
  },

  /**
   * What the unarchive rule needs to know: the status, and the academy's
   * places used (Archived students left out) and its limit.
   */
  async unarchiveFacts(id, run = query, lock = '') {
    const { rows } = await run(
      `SELECT s.status, a.student_limit AS "limit",
              (SELECT count(*)::int FROM students o
                WHERE o.academy_id = a.id AND ${holdsSeatSql('o')}) AS used
         FROM students s JOIN academies a ON a.id = s.academy_id
        WHERE s.id = $1 ${lock}`,
      [id],
    );
    return rows[0];
  },

  /**
   * Archives the student if `decide(facts)` allows it (the lifecycle's
   * canArchive), all in one transaction (#93): the academy and the student are
   * locked first (the same order as adding and unarchiving), then
   *  - they leave every running test they haven't started, and the credit
   *    held for them comes back (as removing a student after Send does);
   *    a test they started keeps its attempt;
   *  - they leave every draft;
   *  - their unpaid competition entries are withdrawn, freeing the seats, and
   *    any waiting payment for those entries is cancelled.
   * Attempts, promotions and certificates all stay.
   * Returns { student, droppedTests, withdrawnEntries, linkIds } where
   * linkIds are the Razorpay links to cancel once the transaction is done.
   */
  async archive(id, decide) {
    const { releaseRegistrationPayments } = await import('./competitionPayment.model.js');
    const { dropNotStartedAttempt } = await import('./academyAssessment.model.js');
    const done = await inTransaction(async (client) => {
      const found = await client.query(`SELECT academy_id FROM students WHERE id = $1`, [id]);
      if (!found.rows[0]) throw new AppError(404, 'NOT_FOUND', 'No such student.');
      const academyId = found.rows[0].academy_id;
      await lockAcademyFor(client, academyId);
      await client.query(`SELECT id FROM students WHERE id = $1 FOR UPDATE`, [id]);
      const decision = decide(await this.archiveFacts(id, (sql, p) => client.query(sql, p)));
      if (!decision.ok) throw new AppError(409, decision.code, decision.reason);

      // The tests before the attempts, the order Start uses, so an archive and
      // a Start at the same moment can't block each other.
      await client.query(
        `SELECT t.id FROM assessments t
          WHERE t.academy_id = $2 AND t.status = 'sent'
            AND t.id IN (SELECT assessment_id FROM attempts WHERE student_id = $1 AND status = 'assigned')
          ORDER BY t.id
            FOR UPDATE`,
        [id, academyId],
      );
      const notStarted = (
        await client.query(
          `SELECT at.id, at.assessment_id
             FROM attempts at JOIN assessments t ON t.id = at.assessment_id
            WHERE at.student_id = $1 AND at.academy_id = $2 AND t.status = 'sent' AND at.status = 'assigned'
            ORDER BY at.assessment_id
            FOR UPDATE OF at`,
          [id, academyId],
        )
      ).rows;
      for (const at of notStarted) {
        await dropNotStartedAttempt(client, {
          attemptId: at.id,
          assessmentId: at.assessment_id,
          academyId,
          studentId: id,
        });
      }
      await client.query(
        `DELETE FROM assessment_students x USING assessments t
          WHERE t.id = x.assessment_id AND t.status = 'draft' AND x.student_id = $1 AND t.academy_id = $2`,
        [id, academyId],
      );

      const unpaid = (
        await client.query(`SELECT id FROM registrations WHERE student_id = $1 AND NOT paid FOR UPDATE`, [id])
      ).rows.map((r) => Number(r.id));
      const linkIds = await releaseRegistrationPayments(
        client,
        unpaid,
        'A student on this payment was archived, so their entry was withdrawn.',
      );
      if (unpaid.length) {
        await client.query(`DELETE FROM registrations WHERE id = ANY($1::bigint[])`, [unpaid]);
      }

      await client.query(
        `UPDATE students SET status = 'archived', archived_at = now(), updated_at = now() WHERE id = $1`,
        [id],
      );
      return { droppedTests: notStarted.length, withdrawnEntries: unpaid.length, linkIds };
    });
    return { student: await this.findById(id), ...done };
  },

  /**
   * Brings an Archived student back as Active if `decide(facts)` allows it
   * (the lifecycle's canUnarchive). The academy row is locked first, as
   * adding a student does, so two unarchives can't both take the last place.
   */
  async unarchive(id, decide) {
    await inTransaction(async (client) => {
      const found = await client.query(`SELECT academy_id FROM students WHERE id = $1`, [id]);
      if (!found.rows[0]) throw new AppError(404, 'NOT_FOUND', 'No such student.');
      await lockAcademyFor(client, found.rows[0].academy_id);
      const decision = decide(
        await this.unarchiveFacts(id, (sql, p) => client.query(sql, p), 'FOR UPDATE OF s'),
      );
      if (!decision.ok) throw new AppError(409, decision.code, decision.reason, null, decision.extra);
      await client.query(
        `UPDATE students SET status = 'active', archived_at = NULL, updated_at = now() WHERE id = $1`,
        [id],
      );
    });
    return this.findById(id);
  },
};
