// AOS26: the Reminders a family gets by itself (D-95), on a REAL Postgres: the
// evening before an exam, the hour before the Slot, and the day an Assessment
// ends. The clock is passed in, far from every other file's days.

import { test, before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { skip, testWorld } from './helpers/world.js';

const DAY = '2037-05-20';
const at = (time, day = DAY) => new Date(`${day}T${time}:00+05:30`);
let world;
let reminders;
let academyId;
let anu;
let ravi;

before(async () => {
  if (skip) return;
  world = await testWorld('FRM');
  reminders = await import('../services/family.reminders.js');
  academyId = await world.academy({ plan_ends_at: at('10:00', '2037-06-20') });
  anu = await world.student(academyId, { name: 'Anu' });
  ravi = await world.student(academyId, { name: 'Ravi' });
});
beforeEach(() => {
  if (!skip) world.messages.in_app.sent.length = 0;
});
after(async () => world?.close());

/** Who was told what since the last look. */
function told() {
  const found = world.messages.in_app.sent.map((m) => [Number(m.studentId), m.subject]);
  world.messages.in_app.sent.length = 0;
  return found.sort((a, b) => a[0] - b[0]);
}

test('an exam: the evening before, then the hour before the slot, once each', { skip }, async () => {
  const competitionId = await world.insert('competitions', {
    public_code: `${world.stamp}C`,
    name: 'Winter Cup',
    exam_opens_at: at('10:00'),
    exam_closes_at: at('12:00'),
    time_limit_minutes: 30,
    seats: 10,
    question_count: 1,
    status: 'registration_open',
  });
  const enter = (studentId, slot, paid) =>
    world.insert('registrations', {
      competition_id: competitionId,
      student_id: studentId,
      academy_id: academyId,
      level: 2,
      slot,
      paid,
    });
  await enter(anu, 11, true);
  await enter(ravi, 10, false); // not paid: removed when the first slot opens
  const { sendExamReminders } = reminders;

  await sendExamReminders(at('17:59', '2037-05-19'));
  assert.deepEqual(told(), []);
  await sendExamReminders(at('18:00', '2037-05-19'));
  assert.match(world.messages.in_app.sent[0].text, /Anu's exam is tomorrow, 11:00–12:00\./);
  assert.deepEqual(told(), [[anu, 'Winter Cup is tomorrow']]);
  await sendExamReminders(at('18:01', '2037-05-19'));
  await sendExamReminders(at('09:59'));
  assert.deepEqual(told(), []);
  await sendExamReminders(at('10:00'));
  await sendExamReminders(at('10:30'));
  assert.deepEqual(told(), [[anu, 'Winter Cup starts soon']]);

  // Its key names the exam second: that is how the Student app's Messages opens it.
  const { rows } = await world.query(
    "SELECT DISTINCT split_part(period_key, ':', 2) AS exam FROM notification_logs WHERE student_id = $1",
    [anu],
  );
  assert.deepEqual(
    rows.map((r) => r.exam),
    [String(competitionId)],
  );

  // The Owner moves the exam a week, the same Slot: both Reminders go again (review, card 7).
  await world.query('UPDATE competitions SET exam_opens_at = $2, exam_closes_at = $3 WHERE id = $1', [
    competitionId,
    at('10:00', '2037-05-27'),
    at('12:00', '2037-05-27'),
  ]);
  await sendExamReminders(at('18:00', '2037-05-26'));
  await sendExamReminders(at('18:01', '2037-05-26'));
  assert.deepEqual(told(), [[anu, 'Winter Cup is tomorrow']]);
  await sendExamReminders(at('10:00', '2037-05-27'));
  assert.deepEqual(told(), [[anu, 'Winter Cup starts soon']]);
});

test('a test that ends soon: only students who have not started, once', { skip }, async () => {
  const assessmentId = await world.insert('assessments', {
    academy_id: academyId,
    public_code: `${world.stamp}A`,
    name: 'Weekly 14',
    levels: '{2}',
    time_limit_minutes: 10,
    question_counts: '{"add_sub": 1}',
    status: 'sent',
    sent_at: at('10:00', '2037-05-18'),
    ends_at: at('20:00'),
  });
  for (const [studentId, status] of [
    [anu, 'assigned'],
    [ravi, 'submitted'],
  ]) {
    await world.insert('attempts', {
      assessment_id: assessmentId,
      student_id: studentId,
      academy_id: academyId,
      status,
    });
  }
  const { sendClosingReminders } = reminders;
  await sendClosingReminders(at('15:59'));
  assert.deepEqual(told(), []);
  await sendClosingReminders(at('16:00'));
  assert.match(
    world.messages.in_app.sent[0].text,
    /Anu hasn't taken Weekly 14 yet\. It ends at 20 May, 8:00 pm/,
  );
  assert.deepEqual(told(), [[anu, 'Weekly 14 ends soon']]);
  await sendClosingReminders(at('17:00'));
  assert.deepEqual(told(), []);

  // Given two more days: they are reminded on the new last day.
  await world.query('UPDATE assessments SET ends_at = $2 WHERE id = $1', [
    assessmentId,
    at('20:00', '2037-05-22'),
  ]);
  await world.query("UPDATE notification_logs SET created_at = $1 WHERE trigger = 'assessment_reminder'", [
    at('16:00'),
  ]);
  await sendClosingReminders(at('17:00', '2037-05-22'));
  assert.deepEqual(told(), [[anu, 'Weekly 14 ends soon']]);
});
