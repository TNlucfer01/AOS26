// AOS26: the server sends the words for each code (spec #55, ticket #59, D-74).

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { AUTO_TRIGGERS, reminderOut } from '../models/reminder.model.js';
import { messageOut } from '../models/notification.model.js';
import { studentOut } from '../controllers/student.controller.js';
import { assessmentOut } from '../controllers/academy.controller.js';
import {
  COMPETITION_STATUS_WORDS,
  REMINDER_WHEN,
  STUDENT_STATUS_WORDS,
  TRIGGER_WORDS,
} from '../services/words.js';

test('every automatic reminder has a name and a "sent when"', () => {
  for (const trigger of AUTO_TRIGGERS) {
    assert.ok(TRIGGER_WORDS[trigger], trigger);
    assert.ok(REMINDER_WHEN[trigger], trigger);
  }
});

test('the message log and Settings use the same reminder words', () => {
  const row = { trigger: 'days_1', enabled: true, channels: ['email'], updated_at: null };
  assert.equal(reminderOut(row).name, 'Plan ends in 1 day');
  assert.equal(reminderOut(row).when, '1 day before the end date');
  const msg = messageOut({ id: 1, student_id: null, trigger: 'expired', status: 'sent' });
  assert.equal(msg.triggerWords, 'Plan expired');
  assert.equal(reminderOut({ ...row, trigger: 'expired' }).name, msg.triggerWords);
});

test('a code with no words yet is sent as the code', () => {
  assert.equal(messageOut({ id: 2, student_id: null, trigger: 'new_kind' }).triggerWords, 'new_kind');
});

test('students and competitions carry their status words', () => {
  assert.equal(
    studentOut({ id: 1, academy_id: 1, status: 'waiting_approval' }).statusWords,
    'Waiting approval',
  );
  for (const status of ['waiting_approval', 'active', 'archived']) assert.ok(STUDENT_STATUS_WORDS[status]);
  for (const status of ['draft', 'registration_open', 'exam_live', 'marked', 'results_released']) {
    assert.ok(COMPETITION_STATUS_WORDS[status]);
  }
});

test("the Owner's assessments carry the words the Academy app shows", () => {
  const row = { id: 1, average_score: null, out_of: null, students_took: 0, students_assigned: 0 };
  assert.equal(assessmentOut({ ...row, status: 'sent' }).statusWords, 'Running');
  assert.equal(assessmentOut({ ...row, status: 'closed' }).statusWords, 'Ended');
});
