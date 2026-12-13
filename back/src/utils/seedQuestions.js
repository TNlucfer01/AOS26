// AOS26: fills the question bank (M08) with competition-grade questions
// matching AOS26/Abacus_Competition_Levels_Guide.pdf (default: 1,000 per level = 9,000 total).
// Idempotent: skips any level that already has >= target count, and skips duplicates.
//
// Usage:
//   npm run db:seed-questions              (1,000 per level)
//   npm run db:seed-questions -- --per-level=100

import { pool } from '../config/db.js';
import { LEVELS, levelName } from '../controllers/student.controller.js';
import { generateLevelQuestions } from './questionGenerator.js';

const BATCH_SIZE = 250;

function parsePerLevel(argv) {
  const arg = argv.find((a) => a.startsWith('--per-level='));
  if (!arg) return 1000;
  const n = Number(arg.split('=')[1]);
  if (!Number.isInteger(n) || n < 1) throw new Error('--per-level must be a positive integer.');
  return n;
}

async function insertBatch(client, rows) {
  const values = [];
  const params = [];
  for (let i = 0; i < rows.length; i++) {
    const base = i * 4;
    values.push(`($${base + 1}, $${base + 2}, $${base + 3}::numeric[], $${base + 4})`);
    params.push(rows[i].level, rows[i].type, rows[i].numbers, rows[i].answer);
  }
  await client.query(
    `INSERT INTO aos26.questions (level, type, numbers, answer) VALUES ${values.join(', ')}`,
    params,
  );
}

async function main() {
  if (!pool) throw new Error('DATABASE_URL is not set. Copy back/.env.example to back/.env first.');
  const perLevel = parsePerLevel(process.argv.slice(2));

  const client = await pool.connect();
  let totalInserted = 0;
  try {
    await client.query('BEGIN');
    for (const level of LEVELS) {
      const { rows: existing } = await client.query(
        `SELECT type, numbers FROM aos26.questions WHERE level = $1`,
        [level],
      );
      const needed = Math.max(0, perLevel - existing.length);
      if (needed === 0) {
        console.log(`${levelName(level)}: already has ${existing.length} questions (skipped).`);
        continue;
      }

      const existingKeys = new Set(
        existing.map((r) => `${level}:${r.type}:${r.numbers.map(Number).join(',')}`),
      );
      const generated = generateLevelQuestions(level, needed, { existingKeys });

      for (let i = 0; i < generated.length; i += BATCH_SIZE) {
        await insertBatch(client, generated.slice(i, i + BATCH_SIZE));
      }
      totalInserted += generated.length;
      console.log(
        `${levelName(level)}: added ${generated.length} questions (now ${existing.length + generated.length}).`,
      );
    }
    await client.query('COMMIT');
    console.log(`Done. Added ${totalInserted} questions across ${LEVELS.length} levels.`);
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
