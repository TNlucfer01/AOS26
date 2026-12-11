// AOS26: applies the SQL files in back/migrations, in name order, once each.
//
// Usage:
//   npm run db:migrate              apply every file not applied yet
//   npm run db:migrate -- --status  only list what is applied and what is waiting
//
// How it remembers: the table aos26.schema_migrations holds the name of every
// file already applied. Each file runs inside a transaction, so a file with an
// error changes nothing (all or nothing).
//
// Rule: never edit a migration file after it has been applied to a shared
// database. Add a new file (004_...sql) instead.

import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pool } from '../config/db.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const migrationsDir = path.join(here, '..', '..', 'migrations'); // back/migrations;
const statusOnly = process.argv.includes('--status');

async function main() {
  if (!pool) throw new Error('DATABASE_URL is not set. Copy back/.env.example to back/.env first.');

  const client = await pool.connect();
  try {
    await client.query('CREATE SCHEMA IF NOT EXISTS aos26');
    await client.query(`
      CREATE TABLE IF NOT EXISTS aos26.schema_migrations (
        filename   text PRIMARY KEY,
        applied_at timestamptz NOT NULL DEFAULT now()
      )`);

    const { rows } = await client.query('SELECT filename FROM aos26.schema_migrations');
    const applied = new Set(rows.map((r) => r.filename));
    const files = (await readdir(migrationsDir)).filter((f) => f.endsWith('.sql')).sort();
    const waiting = files.filter((f) => !applied.has(f));

    for (const f of files) console.log(`${applied.has(f) ? '  applied ' : '  waiting '} ${f}`);
    if (statusOnly || waiting.length === 0) {
      console.log(waiting.length === 0 ? 'Database is up to date.' : `${waiting.length} file(s) waiting.`);
      return;
    }

    for (const file of waiting) {
      const sql = await readFile(path.join(migrationsDir, file), 'utf8');
      process.stdout.write(`Applying ${file} ... `);
      await client.query('BEGIN');
      try {
        await client.query(sql);
        await client.query('INSERT INTO aos26.schema_migrations (filename) VALUES ($1)', [file]);
        await client.query('COMMIT');
        console.log('done');
      } catch (err) {
        await client.query('ROLLBACK');
        console.log('FAILED');
        throw err;
      }
    }
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
