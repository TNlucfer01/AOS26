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
  const clientAdapter = {
    query: (text, params) => pg.query(text, params),
    release: () => {},
  };
  return {
    connect: async () => clientAdapter,
    end: async () => pg.close(),
    on: () => {},
  };
}
