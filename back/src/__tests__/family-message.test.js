// AOS26: the Family message module (architecture review #4): the once-only
// key and the one row shape of the Academy app's Messages sent list. No DB.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { familyMessageKey, familyMessageOut } from '../services/familyMessage.service.js';

test('the once-only key keeps the formats already in the message log', () => {
  assert.equal(familyMessageKey(['assessment_sent', 12, 34]), 'assessment_sent:12:34:in_app');
  assert.equal(
    familyMessageKey(['assessment_reminder', 12, 1700000000000, 34]),
    'assessment_reminder:12:1700000000000:34:in_app',
  );
  assert.equal(familyMessageKey(['comp', 5, 'reg', 9]), 'comp:5:reg:9:in_app');
  assert.equal(familyMessageKey(undefined), null, 'no parts: sent each time (Promotion)');
  assert.equal(familyMessageKey([]), null);
});

test('a Messages sent row says what the family got and whether they saw it, never Resend', () => {
  const row = {
    id: '7',
    student_id: '3',
    student_name: 'Asha',
    trigger: 'promotion',
    channel: 'in_app',
    recipient: 'Student app',
    about: 'Level 2',
    subject: 'Moved up to Level 2',
    body: 'Asha has moved up to Level 2.',
    status: 'failed',
    error: 'No app yet',
    has_body: true,
    seen_at: null,
    created_at: new Date('2026-12-02T05:00:00Z'),
    sent_at: null,
  };
  const out = familyMessageOut(row);
  assert.equal(out.id, 7);
  assert.equal(out.studentId, 3);
  assert.equal(out.text, 'Asha has moved up to Level 2.');
  assert.equal(out.error, 'No app yet', 'the reason only when it failed');
  assert.equal(out.seenAt, null);
  assert.equal(out.seenWords !== null, true, 'an in-app row says seen or not seen');
  assert.equal(out.createdAt, '2026-12-02T05:00:00.000Z');
  assert.equal('canResend' in out, false, 'Resend is the owner website only');
  assert.equal(familyMessageOut({ ...row, status: 'sent' }).error, null);
});
