// AOS26: students (M07). The owner can see and change every academy's
// students; each academy will manage its own from the Academy app later.
//
// Delete is a real delete (12 Dec), but only for a student with no assessment
// attempts and no competition registrations (ticket #37, D-72); the rule lives
// in services/student.lifecycle.js. Their level history goes with them. The
// message log keeps its rows, with the student link emptied.

import { inTransaction, query } from '../config/db.js';
import { AppError } from '../utils/httpError.js';
import { listFilter } from '../utils/listFilter.js';
import { assertCan, lockAcademyFor } from '../services/academy.standing.js';
import { accuracySql, levelSatSql, paperLengthSql } from '../services/attempt.result.js';
import { HANDED_IN_SQL } from '../services/assessment.attempt.js';
import { levelName } from '../services/question.rules.js';
import { STUDENT_STATUS_WORDS, wordsFor } from '../services/words.js';
import { dropNotStartedAttempt } from './assessmentPlace.model.js';
import { releaseRegistrationPayments } from './competitionPayment.model.js';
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

const SEARCH_COLUMNS = [
  's.name',
  's.father_name',
  's.mother_name',
  's.parent_phone',
  's.whatsapp',
  's.email',
  's.roll_no',
];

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
    `${who} inactive. Make them active first to pick them.`,
    'studentIds',
    { studentIds: sorted.map((r) => Number(r.id)) },
  );
}

const noAcademy = () => new AppError(400, 'REQUIRED', 'Choose an academy.', 'academyId');

/** Locks the academy row, then checks its plan is running (D-26) and there is a free seat. */
async function assertSeat(client, academyId) {
  const a = await lockAcademyFor(client, academyId, {
    action: 'addStudent',
    field: 'academyId',
    columns: ['a.student_limit'],
    missing: noAcademy,
  });
  // Counted only once the lock is ours: counted in the locking query, it would
  // miss a student added while that query waited, and give the last place twice.
  const { rows } = await client.query(
    `SELECT count(*)::int AS used FROM students s WHERE s.academy_id = $1 AND ${holdsSeatSql('s')}`,
    [academyId],
  );
  assertCan({ ...a, students_used: rows[0].used }, 'addStudent', { field: 'academyId' });
}

/**
 * Adds these students, Waiting approval and with no password yet, and returns
 * their ids. The caller has locked the academy and checked there is room.
 */
async function insertStudents(client, academyId, students) {
  const column = (field) => students.map((s) => s[field]);
  // roll_no must be filled in on insert; it becomes AB + (10000 + id) right
  // after, once the id is known. It is also the login username.
  const { rows } = await client.query(
    `INSERT INTO students (academy_id, name, father_name, mother_name, parent_phone, whatsapp,
                           email, level, roll_no, status)
     SELECT $1::bigint, t.name, t.father_name, t.mother_name, t.parent_phone, t.whatsapp, t.email, t.level,
            'new-' || gen_random_uuid(), 'waiting_approval'
       FROM unnest($2::text[], $3::text[], $4::text[], $5::text[], $6::text[], $7::text[], $8::smallint[])
              WITH ORDINALITY
              AS t(name, father_name, mother_name, parent_phone, whatsapp, email, level, place)
      ORDER BY t.place
     RETURNING id`,
    [
      academyId,
      column('name'),
      column('fatherName'),
      column('motherName'),
      column('parentPhone'),
      column('whatsapp'),
      column('email'),
      column('level'),
    ],
  );
  const ids = rows.map((r) => r.id);
  await client.query(
    `UPDATE students SET roll_no = 'AB' || (10000 + id), login_username = 'AB' || (10000 + id)
      WHERE id = ANY($1::bigint[])`,
    [ids],
  );
  return ids;
}

/** What the Student import needs to know about the academy (services/student.import.js). */
async function importFactsOf(academy, academyId, run) {
  const { rows } = await run(
    `SELECT name, coalesce(parent_phone, '') AS parent_phone, roll_no, status
       FROM students WHERE academy_id = $1`,
    [academyId],
  );
  // Archived students hold no place (AD-21), as holdsSeatSql says.
  return { academy, students: rows, used: rows.filter((r) => r.status !== 'archived').length };
}

export const studentStore = {
  /**
   * f = { search, academyId, level, status, hideArchived, sort, limit, offset } -> { rows, total }
   * Every student, unless a limit is asked for; `total` counts them all either way.
   * hideArchived leaves Archived students out when no status is chosen (the
   * Academy app's Students list shows them only under the Archived chip).
   */
  async list(f = {}) {
    const filter = listFilter();
    filter.search(f.search, SEARCH_COLUMNS);
    filter.is('s.academy_id', f.academyId);
    filter.is('s.level', f.level);
    filter.is('s.status', f.status);
    if (!f.status && f.hideArchived) filter.add(holdsSeatSql('s'));
    const total = await query(`SELECT count(*)::int AS n FROM students s ${filter.where()}`, filter.params);
    const { rows } = await query(
      `${LIST_SQL} ${filter.where()}
        ORDER BY ${orderBySql(f.sort, SORT_COLUMNS, 'lower(s.name), s.id', 's.id')}
        LIMIT ${f.limit ?? 'ALL'} OFFSET ${f.offset ?? 0}`,
      filter.params,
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
      return (await insertStudents(client, s.academyId, [s]))[0];
    });
    return this.findById(id);
  },

  /**
   * The academy's plan, student limit and students, for checking an import.
   * Locks nothing: addMany asks again with the academy locked.
   */
  async importFacts(academyId) {
    const { rows } = await query(
      `SELECT name, status, plan_ends_at, login_paused_at, student_limit FROM academies WHERE id = $1`,
      [academyId],
    );
    if (!rows[0]) throw noAcademy();
    return importFactsOf(rows[0], academyId, query);
  },

  /**
   * Adds many students at once (Student import, #217): with the academy
   * locked, `choose(facts)` gives the ones to add or throws why not, and all of
   * them are saved or none. Returns the new students in the order given.
   */
  async addMany(academyId, choose) {
    const ids = await inTransaction(async (client) => {
      const academy = await lockAcademyFor(client, academyId, {
        columns: ['a.student_limit'],
        missing: noAcademy,
      });
      const facts = await importFactsOf(academy, academyId, (sql, p) => client.query(sql, p));
      const students = choose(facts);
      return students.length ? insertStudents(client, academyId, students) : [];
    });
    if (!ids.length) return [];
    return (await query(`${LIST_SQL} WHERE s.id = ANY($1::bigint[]) ORDER BY s.id`, [ids])).rows;
  },

  /**
   * Edit a student's details. Their Level stays as it is, unless the Owner
   * corrects it (D-86): correction = { from, to, note }. It is refused, and
   * nothing is saved, when the student is no longer in the Level `from`, so a
   * form opened before a Promotion can't undo it. The move goes through
   * moveLevels, so it is in the Level history.
   */
  async update(id, s, correction = null) {
    await inTransaction(async (client) => {
      const { rows } = await client.query(
        `SELECT id, name, academy_id, level FROM students WHERE id = $1 FOR UPDATE`,
        [id],
      );
      if (!rows[0]) throw new AppError(404, 'NOT_FOUND', 'No such student.');
      const level = Number(rows[0].level);
      if (correction && (correction.from ?? level) !== level) {
        throw new AppError(
          409,
          'LEVEL_CHANGED',
          `${rows[0].name} is now in ${levelName(level)}. Refresh the page and try again.`,
          'level',
        );
      }
      await client.query(
        `UPDATE students
            SET name = $2, father_name = $3, mother_name = $4, parent_phone = $5, whatsapp = $6,
                email = $7, updated_at = now()
          WHERE id = $1`,
        [id, s.name, s.fatherName, s.motherName, s.parentPhone, s.whatsapp, s.email],
      );
      if (!correction) return;
      await moveLevels(client, 'ownerEdit', {
        academyId: rows[0].academy_id,
        pick: () => rows,
        toLevel: () => correction.to,
        reason: correction.note ?? 'Changed by Markitech',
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
        throw new AppError(
          409,
          'INVALID_STATUS',
          `Only a student waiting for approval can be approved. This one is ${wordsFor(STUDENT_STATUS_WORDS, s.status).toLowerCase()}.`,
        );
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
        `SELECT at.id, at.assessment_id, t.name AS assessment_name, t.public_code,
                at.status, at.score, ${accuracySql('at', 's')} AS accuracy_percent, at.time_taken_seconds,
                coalesce(at.submitted_at, at.started_at, at.created_at) AS taken_at,
                ${levelSatSql('at', 's')} AS level, ${paperLengthSql('at', 's')} AS out_of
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
      // A promotion's certificate goes with it; the rule above allows no other kind.
      await client.query(
        `DELETE FROM certificates WHERE promotion_id IN (SELECT id FROM promotions WHERE student_id = $1)`,
        [id],
      );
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
    const done = await inTransaction(
      async (client) => {
        const found = await client.query(`SELECT academy_id FROM students WHERE id = $1`, [id]);
        if (!found.rows[0]) throw new AppError(404, 'NOT_FOUND', 'No such student.');
        const academyId = found.rows[0].academy_id;
        await lockAcademyFor(client, academyId);
        // The Competitions before the student, the order registering uses: closing
        // registration or paying for an entry then waits for this, or this for it.
        await client.query(
          `SELECT id FROM competitions
          WHERE id IN (SELECT competition_id FROM registrations WHERE student_id = $1 AND NOT paid)
          ORDER BY id FOR UPDATE`,
          [id],
        );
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
          await client.query(`SELECT id FROM registrations WHERE student_id = $1 AND NOT paid FOR UPDATE`, [
            id,
          ])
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
      },
      { again: true },
    );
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
