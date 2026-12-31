// AOS26: which archive button the website's student page shows (#95).
import test from 'node:test';
import assert from 'node:assert/strict';
import { archiveButton, archivedOnWords } from './archiveActions.js';

const ok = { ok: true };

test('an Active student gets Archive', () => {
  assert.deepEqual(archiveButton({ status: 'active' }, ok, { ok: false, reason: 'not archived' }), {
    action: 'archive',
    label: 'Make inactive',
    blockedReason: null,
  });
});

test("a refused archive carries the server's reason as it is", () => {
  const reason =
    'Ravi M. has a paid place in Winter Cup. You can make them inactive after its results are out.';
  assert.equal(archiveButton({ status: 'active' }, { ok: false, reason }, ok).blockedReason, reason);
});

test('an Archived student gets Unarchive, with the limit reason when full', () => {
  assert.equal(archiveButton({ status: 'archived' }, ok, ok).action, 'unarchive');
  const reason =
    'This academy is at 100 of 100 students. Make someone inactive, raise the limit or change its package first.';
  assert.equal(archiveButton({ status: 'archived' }, ok, { ok: false, reason }).blockedReason, reason);
});

test('a student waiting for approval has no archive button', () => {
  assert.equal(archiveButton({ status: 'waiting_approval' }, ok, ok), null);
});

test('the banner says when they were archived', () => {
  assert.equal(
    archivedOnWords('2026-12-20T05:00:00Z', () => '20 Dec 2026'),
    'Inactive since 20 Dec 2026',
  );
  assert.equal(
    archivedOnWords(null, () => 'x'),
    'Inactive',
  );
});
