// AOS26: puts the starting rows in an empty database. Safe to run twice.
//
//   npm run db:seed
//
// Creates:
// * the Markitech owner login from OWNER_NAME, OWNER_EMAIL and OWNER_PASSWORD in .env
// * the 3 packages (Basic / Standard / Pro, D-36) with NO prices or limits,
//   because those are still waiting on the supervisor. The owner fills them
//   in on the Packages page (M05).
//
// The bigger demo data (academies, students, results, a competition) comes
// with the modules that show it, so this file stays small for now.

import bcrypt from 'bcryptjs';
import { pool } from '../src/db.js';

async function main() {
  if (!pool) throw new Error('DATABASE_URL is not set. Copy server/.env.example to server/.env first.');

  const name = process.env.OWNER_NAME || 'Markitech owner';
  const email = process.env.OWNER_EMAIL;
  const password = process.env.OWNER_PASSWORD;
  if (!email || !password) throw new Error('Set OWNER_EMAIL and OWNER_PASSWORD in server/.env first.');
  if (password.length < 10) throw new Error('OWNER_PASSWORD must be at least 10 characters.');

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // Cost 12 = how much work hashing takes. Slower for attackers, still quick for one login.
    const hash = await bcrypt.hash(password, 12);
    const owner = await client.query(
      `INSERT INTO aos26.owners (name, email, password_hash) VALUES ($1, $2, $3)
       ON CONFLICT ((lower(email))) DO NOTHING
       RETURNING id`,
      [name, email, hash],
    );
    console.log(
      owner.rowCount ? `Owner created: ${email}` : `Owner ${email} already exists (password unchanged).`,
    );

    const packages = await client.query(
      `INSERT INTO aos26.packages (sort_order, name) VALUES (1, 'Basic'), (2, 'Standard'), (3, 'Pro')
       ON CONFLICT (sort_order) DO NOTHING`,
    );
    console.log(`Packages added: ${packages.rowCount} (prices and limits left empty on purpose).`);

    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
