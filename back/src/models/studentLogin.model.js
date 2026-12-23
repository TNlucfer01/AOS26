// AOS26: every database query the Student app login needs (student app #3).
//
// Like models/academyLogin.model.js: the login rules live in the controller
// (controllers/studentAuth.controller.js), the SQL lives here.

import { query } from '../config/db.js';

const LOGIN_SQL = `
  SELECT s.id, s.name, s.roll_no, s.level, s.status, s.password_hash,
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

  /** The student with this id, or undefined. Used by "who am I". */
  async findById(id) {
    return (await query(`${LOGIN_SQL} WHERE s.id = $1`, [id])).rows[0];
  },
};
