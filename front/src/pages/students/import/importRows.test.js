// AOS26: the rows of an imported file, as one table (D-90).
import test from 'node:test';
import assert from 'node:assert/strict';
import { importRows } from './importRows.js';

test('puts the three lists together in the order of the file', () => {
  const rows = importRows({
    ready: [{ row: 2, name: 'Priya', levelName: 'Level 2' }],
    toFix: [{ row: 4, name: '', reasons: ["Student's name is missing.", 'Level is missing.'] }],
    skipped: [{ row: 3, name: 'Arun', reason: 'Already in this academy (AB10007).' }],
  });
  assert.deepEqual(rows, [
    { row: 2, name: 'Priya', result: 'ready', details: ['Level 2'] },
    { row: 3, name: 'Arun', result: 'there', details: ['Already in this academy (AB10007).'] },
    { row: 4, name: '', result: 'fix', details: ["Student's name is missing.", 'Level is missing.'] },
  ]);
});

test('after the import only the rows left out remain', () => {
  assert.deepEqual(importRows({ added: [{ id: 1 }], toFix: [], skipped: [] }), []);
});
