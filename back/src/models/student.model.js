// AOS26: students (M07). The owner can see and change every academy's
// students; each academy will manage its own from the Academy app later.
//
// Delete is a real delete (12 Dec: "can delete the student"). Everything that
// belongs only to that student goes with it (their test answers, attempts,
// level history, competition entries). Credit history and the message log
// keep their rows, with the student link emptied, because those are the
// academy's records, not the student's.

import { inTransaction, query } from '../config/db.js';
import { AppError } from '../utils/httpError.js';

const LIST_SQL = `
  SELECT s.id, s.academy_id, a.name AS academy_name, s.name, s.father_name, s.mother_name,
         s.parent_phone, s.whatsapp, s.email, s.level, s.roll_no, s.login_username,
         s.password_hash IS NOT NULL AS has_login, s.status, s.created_at, s.updated_at
    FROM students s
    JOIN academies a ON a.id = s.academy_id`;

function likeParam(text) {
  return `%${text.replace(/[\\%_]/g, (ch) => `\\${ch}`)}%`;
}

/** Locks the academy row, then checks there is a free seat. */
async function assertSeat(client, academyId) {
  const { rows } = await client.query(
    `SELECT a.status, a.student_limit,
            (SELECT count(*)::int FROM students s WHERE s.academy_id = a.id AND s.status <> 'archived') AS used
       FROM academies a WHERE a.id = $1 FOR UPDATE`,
    [academyId],
  );
  const a = rows[0];
  if (!a) throw new AppError(400, 'REQUIRED', 'Choose an academy.', 'academyId');
  if (a.status !== 'active') {
    throw new AppError(
      409,
      'NOT_ACTIVE',
      "This academy's plan isn't running, so it can't add students.",
      'academyId',
    );
  }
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
  /** f = { search, academyId, level, limit, offset } -> { rows, total } */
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
    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const total = await query(`SELECT count(*)::int AS n FROM students s ${whereSql}`, params);
    const { rows } = await query(
      `${LIST_SQL} ${whereSql} ORDER BY lower(s.name), s.id LIMIT ${f.limit ?? 5000} OFFSET ${f.offset ?? 0}`,
      params,
    );
    return { rows, total: total.rows[0].n };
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
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'new-' || gen_random_uuid(), 'active')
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
   * Edit a student. A level change also writes a promotions row, so the
   * level history shows who moved when.
   */
  async update(id, s, ownerNote = null) {
    await inTransaction(async (client) => {
      const { rows } = await client.query(`SELECT academy_id, level FROM students WHERE id = $1 FOR UPDATE`, [
        id,
      ]);
      const before = rows[0];
      if (!before) throw new AppError(404, 'NOT_FOUND', 'No such student.');
      await client.query(
        `UPDATE students
            SET name = $2, father_name = $3, mother_name = $4, parent_phone = $5, whatsapp = $6,
                email = $7, level = $8, updated_at = now()
          WHERE id = $1`,
        [id, s.name, s.fatherName, s.motherName, s.parentPhone, s.whatsapp, s.email, s.level],
      );
      if (before.level !== s.level) {
        await client.query(
          `INSERT INTO promotions (student_id, academy_id, from_level, to_level, note)
           VALUES ($1, $2, $3, $4, $5)`,
          [id, before.academy_id, before.level, s.level, ownerNote ?? 'Changed by Markitech'],
        );
      }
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

  async setLogin(id, login) {
    await query(
      `UPDATE students SET login_username = $2, password_hash = $3, updated_at = now() WHERE id = $1`,
      [id, login.username, login.passwordHash],
    );
  },

  /** Deletes the student and everything that is only theirs. */
  async remove(id) {
    return inTransaction(async (client) => {
      await client.query(
        `DELETE FROM competition_answers WHERE competition_attempt_id IN (
           SELECT ca.id FROM competition_attempts ca JOIN registrations r ON r.id = ca.registration_id
            WHERE r.student_id = $1)`,
        [id],
      );
      await client.query(
        `DELETE FROM certificates WHERE competition_attempt_id IN (
           SELECT ca.id FROM competition_attempts ca JOIN registrations r ON r.id = ca.registration_id
            WHERE r.student_id = $1)`,
        [id],
      );
      await client.query(
        `DELETE FROM competition_attempts WHERE registration_id IN (SELECT id FROM registrations WHERE student_id = $1)`,
        [id],
      );
      await client.query(`DELETE FROM registrations WHERE student_id = $1`, [id]);
      await client.query(
        `DELETE FROM answers WHERE attempt_id IN (SELECT id FROM attempts WHERE student_id = $1)`,
        [id],
      );
      // credit_history.attempt_id and notification_logs.student_id empty themselves (ON DELETE SET NULL).
      await client.query(`DELETE FROM attempts WHERE student_id = $1`, [id]);
      await client.query(`DELETE FROM promotions WHERE student_id = $1`, [id]);
      const { rowCount } = await client.query(`DELETE FROM students WHERE id = $1`, [id]);
      return rowCount > 0;
    });
  },
};
