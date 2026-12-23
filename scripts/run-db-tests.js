// AOS26: cross-platform runner for db-*.test.js (uses DATABASE_URL if set, or in-memory PGlite).
import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import path from 'node:path';

const testsDir = path.resolve('back/src/__tests__');
const includeDemo = process.env.AOS26_DEMO_TEST === '1';
const dbTests = readdirSync(testsDir)
  .filter((name) => name.startsWith('db-') && name.endsWith('.test.js'))
  .filter((name) => includeDemo || name !== 'db-seed-demo.test.js')
  .sort()
  .map((name) => path.join('src', '__tests__', name));

// With DATABASE_URL, one file at a time: every DB test shares that database, so
// files run side by side can trip over each other (one file's assessment clock closing
// another file's running assessments, or two files taking the same package
// sort_order). Without it each file is its own process with its own in-memory
// database, so a few can run at once.
const atOnce = process.env.DATABASE_URL ? 1 : 3;
const result = spawnSync(process.execPath, ['--test', `--test-concurrency=${atOnce}`, ...dbTests], {
  cwd: path.resolve('back'),
  stdio: 'inherit',
  env: { ...process.env, AOS26_DB_TEST: '1' },
});

process.exit(result.status ?? 1);
