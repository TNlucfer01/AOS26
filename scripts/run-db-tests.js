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

const result = spawnSync(process.execPath, ['--test', ...dbTests], {
  cwd: path.resolve('back'),
  stdio: 'inherit',
  env: { ...process.env, AOS26_DB_TEST: '1' },
});

process.exit(result.status ?? 1);
