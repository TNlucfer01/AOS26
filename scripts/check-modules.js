// AOS26: checks design/modules/*.md match what the generator makes.
// Fails if the generator is broken, or if a module file was hand-edited or is stale
// (the rule is: edit the step files, then regenerate).
// It puts your files back afterwards, so running it never loses an edit.
// Run: npm run check:modules  (CI runs it too).
import { execSync } from 'node:child_process';
import { readdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';

const DIR = 'design/modules';

// Read every module file into a map: file name -> text.
function snapshot() {
  const files = new Map();
  for (const name of readdirSync(DIR)) files.set(name, readFileSync(join(DIR, name), 'utf8'));
  return files;
}

// Ignore Windows vs Linux line endings when comparing.
const same = (a, b) => a?.replace(/\r\n/g, '\n') === b?.replace(/\r\n/g, '\n');

const before = snapshot();
let after;
try {
  // If the generator crashes, execSync throws and the check fails.
  execSync('node design/tools/build-modules.js design', { stdio: 'ignore' });
  after = snapshot();
} catch {
  console.error('The module generator crashed. Run "node design/tools/build-modules.js design" to see why.');
  process.exit(1);
} finally {
  // Put the files back exactly as they were, and remove any the generator added.
  for (const name of readdirSync(DIR)) if (!before.has(name)) rmSync(join(DIR, name));
  for (const [name, text] of before) writeFileSync(join(DIR, name), text);
}

const names = new Set([...before.keys(), ...after.keys()]);
const stale = [...names].filter((name) => !same(before.get(name), after.get(name)));
if (stale.length > 0) {
  console.error(
    `These files in ${DIR} don't match the generator:\n  ${stale.join('\n  ')}\n` +
      'Edit the step files (not the modules), run "node design/tools/build-modules.js design", and commit the result.',
  );
  process.exit(1);
}
console.log(`${DIR} is up to date.`);
