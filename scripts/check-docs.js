// AOS26: checks the company rule on every Markdown doc in git.
// Rule: the file name starts with "AOS26-" and line 1 is exactly "AOS26".
// Run: npm run check:docs  (CI runs it too, so a bad doc shows a red ✗).
import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';

// Files that keep their standard names (tools look for these exact names).
const EXEMPT = new Set(['CLAUDE.md', 'README.md']);

// Ask git for the tracked .md files, so node_modules and untracked drafts are skipped.
const files = execSync('git ls-files "*.md"', { encoding: 'utf8' }).split('\n').filter(Boolean);

const problems = [];
for (const file of files) {
  const name = basename(file);
  if (EXEMPT.has(name)) continue;
  if (!name.startsWith('AOS26-')) problems.push(`${file}: name must start with "AOS26-"`);
  // Split on \r?\n so Windows line endings (CRLF) don't break the check.
  const firstLine = readFileSync(file, 'utf8').split(/\r?\n/)[0];
  if (firstLine !== 'AOS26') problems.push(`${file}: line 1 must be "AOS26" (found "${firstLine}")`);
}

if (problems.length > 0) {
  console.error(`AOS26 doc rule broken in ${problems.length} place(s):\n  ${problems.join('\n  ')}`);
  process.exit(1);
}
console.log(`AOS26 doc rule OK (${files.length} Markdown files checked).`);
