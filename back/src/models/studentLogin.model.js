// AOS26: every database query the Student app login needs (student app #3).
//
// Like models/academyLogin.model.js: the login rules live in the controller
// (controllers/studentAuth.controller.js), the SQL lives here.

import { query } from '../config/db.js';
import { countWrongPassword } from '../services/login.lock.js';

const LOGIN_SQL = `
  SELECT s.id, s.name, s.roll_no, s.level, s.status, s.password_hash, s.locked_until,
         s.academy_id, a.name AS academy_name
    FROM students s
    JOIN academies a ON a.id = s.academy_id`;

export const studentLoginStore = {
  /** The student whose login is this roll number (any capital letters), or undefined. */
  async findByLogin(username) {
    const { rows } = await query(
      `${LOGIN_SQL} WHERE lower(s.login_username) = lower($1) ORDER BY s.id LIMIT 1`,
      [username],
    );
    return rows[0];
  },

  /** Count one wrong password (services/login.lock.js). */
  async recordWrongPassword(id) {
    return countWrongPassword('students', id);
  },

  /**
   * A right password: clear the wrong-try count. False, and nothing changes,
   * if the login was locked or replaced after `student` was read.
   */
  async recordLogin(student) {
    const { rows } = await query(
      `UPDATE students SET failed_logins = 0, locked_until = NULL
        WHERE id = $1 AND password_hash = $2 AND (locked_until IS NULL OR locked_until <= now())
        RETURNING id`,
      [student.id, student.password_hash],
    );
    return rows.length > 0;
  },

  /** The student with this id, or undefined. Used by "who am I". */
  async findById(id) {
    return (await query(`${LOGIN_SQL} WHERE s.id = $1`, [id])).rows[0];
  },
};
