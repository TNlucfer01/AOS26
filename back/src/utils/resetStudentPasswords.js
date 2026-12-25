// AOS26: gives every active Student the password made from their details (D-89).
//
//   npm run db:student-passwords            only count, change nothing
//   npm run db:student-passwords -- --yes   change them
//
// Every changed Student is logged out on every phone, and no message is sent.
// Archived and waiting Students get theirs from Send login or Approve.

import { pool, query } from '../config/db.js';
import { studentStore } from '../models/student.model.js';
import { makeLogin, studentPassword } from '../services/login.service.js';

async function main() {
  if (!pool) throw new Error('DATABASE_URL is not set. Copy back/.env.example to back/.env first.');

  const { rows } = await query(
    `SELECT id, name, roll_no, parent_phone FROM students WHERE status = 'active' ORDER BY id`,
  );
  const ready = [];
  for (const student of rows) {
    try {
      ready.push({ student, password: studentPassword(student) });
    } catch (err) {
      console.log(`Skipped ${student.roll_no}: ${err.message}`);
    }
  }
  console.log(`${ready.length} of ${rows.length} active students can get the new password.`);
  if (!process.argv.includes('--yes')) {
    console.log('Nothing changed. Add -- --yes to change them.');
    return;
  }
  for (const { student, password } of ready) {
    await studentStore.setLogin(student.id, await makeLogin(student.roll_no, password));
  }
  console.log(`Changed ${ready.length} passwords.`);
}

main()
  .catch((err) => {
    console.error(err.message);
    process.exitCode = 1;
  })
  .finally(() => pool?.end());
