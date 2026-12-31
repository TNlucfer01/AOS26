// AOS26: the database connection (PostgreSQL on Supabase).
//
// A "pool" keeps a few connections open and lends them out, which is much
// faster than opening a new connection for every request.

import pg from 'pg';
import { config } from './env.js';

// All our tables live in their own Postgres schema called "aos26".
// Why: the same Supabase project may already hold other tables in "public",
// and Supabase's auto-generated Data API only exposes "public". Keeping our
// tables in "aos26" means no name clashes and no accidental public access:
// only this backend (which holds the password) can read them.
export const SCHEMA = 'aos26';

export let pool = config.databaseUrl
  ? new pg.Pool({
      connectionString: config.databaseUrl,
      // Supabase's certificate isn't in Node's default list, so we keep the
      // connection encrypted but skip the certificate-name check. To verify
      // fully, download Supabase's CA cert and pass it as `ca` here.
      ssl: config.databaseSsl ? { rejectUnauthorized: false } : false,
      // Supabase's Session pooler allows 15 on the free plan. The rest are for
      // migrations, a new server starting beside the old one, and our own tools.
      max: 10,
    })
  : null;

if (!pool && process.env.AOS26_DB_TEST === '1') {
  const { createPglitePool } = await import('../utils/pglitePool.js');
  pool = await createPglitePool();
}

if (pool) {
  pool.on('error', (err) => console.error('Postgres pool error:', err.message));
}

// Connections we have already pointed at the "aos26" schema.
const prepared = new WeakSet();

/**
 * Borrow a connection that looks in "aos26" first, so queries can say
 * `SELECT * FROM academies` instead of `aos26.academies`.
 * Use it directly for transactions, and always call client.release() after.
 * Needs Supabase's *Session* pooler (port 5432), not Transaction mode,
 * because the setting must stay on the connection.
 */
export async function getClient() {
  if (!pool) throw new Error('DATABASE_URL is not set, so there is no database.');
  const client = await pool.connect();
  if (!prepared.has(client)) {
    await client.query(`SET search_path TO ${SCHEMA}, public`);
    prepared.add(client);
  }
  return client;
}

/** Run one SQL query. Always pass values as $1, $2... never glue them into the string. */
export async function query(text, params) {
  const client = await getClient();
  try {
    return await client.query(text, params);
  } finally {
    client.release();
  }
}

/** True if the database answers. Used by the health check. */
export async function pingDatabase() {
  if (!pool) return { ok: false, reason: 'DATABASE_URL not set' };
  try {
    await query('SELECT 1');
    return { ok: true };
  } catch (err) {
    return { ok: false, reason: err.code || 'unreachable' };
  }
}

// Postgres stopped a transaction because two waited for each other (a deadlock).
const STOPPED = '40P01';

/**
 * Runs fn(client) in one transaction: all of it is saved, or none of it.
 * Why: a renewal writes the payment, the plan and the credit history. If
 * one of them fails half way, nothing should be left half done.
 * With { again: true } a transaction Postgres stopped to end a deadlock runs once
 * more: nothing of the first try was saved. Then fn must do nothing outside it.
 */
export async function inTransaction(fn, { again = false } = {}) {
  try {
    return await runTransaction(fn);
  } catch (err) {
    if (again && err.code === STOPPED) return runTransaction(fn);
    throw err;
  }
}

async function runTransaction(fn) {
  const client = await getClient();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}
