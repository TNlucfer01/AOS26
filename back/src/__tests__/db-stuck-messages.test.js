// AOS26: a message the server stopped in the middle of (its row says "sending")
// gets a way back (review of 31 Dec 2026, card 6). Skipped unless AOS26_DB_TEST=1.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { skip, testWorld } from './helpers/world.js';

let world;
let academyId;
let anu;
before(async () => {
  if (skip) return;
  world = await testWorld('STK');
  academyId = await world.academy();
  anu = await world.student(academyId);
});
after(() => world?.close());

/** A row as sendMessage() writes it just before it sends. */
const sending = (minutesAgo, row) =>
  world.insert('notification_logs', {
    academy_id: academyId,
    status: 'sending',
    subject: 'Words',
    body: 'Hello',
    created_at: new Date(Date.now() - minutesAgo * 60_000),
    ...row,
  });
const inApp = (minutesAgo) =>
  sending(minutesAgo, {
    channel: 'in_app',
    recipient: 'Student app',
    student_id: anu,
    trigger: 'assessment_sent',
    period_key: `${world.stamp}:${minutesAgo}:in_app`,
  });
const rowOf = async (id) =>
  (await world.query('SELECT status, tries, error FROM notification_logs WHERE id = $1', [id])).rows[0];

test('after a restart the next check picks it up, and every list can see it', { skip }, async () => {
  const { runReminders } = await import('../services/reminder.service.js');
  const [now, tenMinutes, threeHours] = [await inApp(0), await inApp(10), await inApp(180)];
  const reminder = await sending(60, {
    channel: 'email',
    recipient: `${world.stamp}@test.local`,
    trigger: 'days_3',
    period_key: `${world.stamp}:days_3`,
  });
  world.messages.in_app.sent.length = 0;
  world.messages.email.sent.length = 0;

  await runReminders();
  const sentTo = () => world.messages.in_app.sent.map((m) => Number(m.logId));
  assert.equal((await rowOf(now)).status, 'sending', 'it may be on its way');
  assert.equal((await rowOf(tenMinutes)).status, 'sent');
  assert.deepEqual(sentTo(), [Number(tenMinutes)]);
  // Old news waits for Resend; the Owner's Dashboard and the academy's page show it as failed.
  const old = await rowOf(threeHours);
  assert.equal(old.status, 'failed');
  assert.match(old.error, /stopped before this was sent/);
  // An automatic Reminder by email has its 3 tries (D-34).
  assert.equal((await rowOf(reminder)).status, 'sent');
  assert.equal(world.messages.email.sent.filter((m) => m.to === `${world.stamp}@test.local`).length, 1);

  await runReminders();
  assert.equal(sentTo().length, 1, 'once');
});
