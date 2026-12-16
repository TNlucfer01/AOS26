// AOS26: cross-platform runner for front/src/**/*.test.js tests.
import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import path from 'node:path';

function findTests(dir) {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...findTests(full));
    else if (entry.name.endsWith('.test.js')) out.push(full);
  }
  return out;
}

const files = findTests(path.resolve('front/src')).sort();
if (files.length === 0) {
  console.log('No frontend unit test files found.');
  process.exit(0);
}

const result = spawnSync(process.execPath, ['--import', 'tsx', '--test', ...files], {
  cwd: path.resolve('front'),
  stdio: 'inherit',
});
process.exit(result.status ?? 1);
