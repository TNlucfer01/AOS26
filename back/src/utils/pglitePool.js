// AOS26: in-memory PostgreSQL pool adapter backed by PGlite for local DB tests.
// Only loaded dynamically when AOS26_DB_TEST=1 and DATABASE_URL is not set.

import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const migrationsDir = path.join(here, '..', '..', 'migrations');

/** Create an in-memory PGlite instance with all SQL migrations applied. */
export async function createPglitePool() {
  const { PGlite } = await import('@electric-sql/pglite');
  const pg = new PGlite();
  await pg.exec('CREATE SCHEMA IF NOT EXISTS aos26');
  const files = (await readdir(migrationsDir)).filter((f) => f.endsWith('.sql')).sort();
  for (const file of files) {
    const sql = await readFile(path.join(migrationsDir, file), 'utf8');
    await pg.exec(sql);
  }
  const client = { query: (text, params) => pg.query(text, params) };
  // PGlite has only one connection, so it is lent to one borrower at a time.
  // Shared, two transactions running at once would mix into one.
  // shortcut: asking for a second client while holding one waits forever, set DATABASE_URL for a test that needs two.
  let lastReleased = Promise.resolve();
  return {
    connect: async () => {
      const myTurn = lastReleased;
      let release;
      lastReleased = new Promise((resolve) => {
        release = resolve;
      });
      await myTurn;
      client.release = release;
      return client;
    },
    end: async () => pg.close(),
    on: () => {},
  };
}
