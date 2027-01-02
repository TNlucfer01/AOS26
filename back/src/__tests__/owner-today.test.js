// AOS26: the Owner's list of what needs them, and the morning email that says the same
// (D-102). Pure: no database needed.

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { config } from '../config/env.js';
import { notificationStore } from '../models/notification.model.js';
import { ownerTodayStore } from '../models/ownerToday.model.js';
import { reminderStore } from '../models/reminder.model.js';
import { isMorning, morningMessage, needsOwner, sendMorningEmail } from '../services/owner.today.js';
import { runReminders } from '../services/reminder.service.js';
import { memoryTransport, useTransports } from '../services/transport.js';

const NOTHING = { students_waiting: 0, competitions: [], payments: 0, plans_ending: 0, messages_failed: 0 };
const india = (time) => new Date(`2027-01-04T${time}:00+05:30`);

test('nothing waits: an empty list', () => {
  assert.deepEqual(needsOwner(NOTHING), []);
});

test('each thing says how many, and opens the page where it is done', () => {
  const items = needsOwner({
    students_waiting: 12,
    competitions: [{ id: 7, name: 'Winter Cup' }],
    payments: 1,
    plans_ending: 2,
    messages_failed: 3,
  });
  assert.deepEqual(
    items.map((i) => [i.words, i.path]),
    [
      ['12 students wait for approval', '/students?status=waiting_approval'],
      ['Winter Cup is marked, and its results are not out yet', '/competitions/7'],
      ['1 payment needs a look: paid, but it added nothing or was paid twice', '/payments?status=needs_look'],
      ['2 plans end within 7 days', '/academies?status=expiring'],
      ["3 messages didn't arrive in the last 7 days", '/#not-arrived'],
    ],
  );
  const [results] = needsOwner({ ...NOTHING, competitions: [{ id: 7 }, { id: 8 }] });
  assert.equal(results.path, '/competitions?status=marked', 'several: the list of them');
});

test('the morning email says the same, with a link for each', () => {
  const items = needsOwner({ ...NOTHING, students_waiting: 1, plans_ending: 2 });
  const { subject, text } = morningMessage({ name: 'Priya' }, items);
  assert.equal(subject, 'Abacus Online: 2 things need you');
  assert.match(text, /^Hello Priya,/);
  assert.ok(
    text.includes(`- 1 student waits for approval\n  ${config.appUrl}/students?status=waiting_approval`),
  );
});

test('it goes from 7 until noon in India', () => {
  assert.deepEqual(['06:59', '07:00', '11:59', '12:00'].map(india).map(isMorning), [
    false,
    true,
    true,
    false,
  ]);
});

test('every Owner gets one a day, and nobody when nothing waits', async (t) => {
  let facts = { ...NOTHING, payments: 1 };
  t.mock.method(ownerTodayStore, 'facts', async () => facts);
  t.mock.method(ownerTodayStore, 'owners', async () => [{ id: 'a-1', name: 'Priya', email: 'p@test.local' }]);
  const sent = [];
  const send = async (message) => sent.push(message);

  await sendMorningEmail(send, india('07:30'));
  assert.deepEqual(
    [sent[0].to, sent[0].trigger, sent[0].channel, sent[0].periodKey],
    ['p@test.local', 'owner_morning', 'email', 'owner:a-1:2027-01-04'],
  );
  facts = NOTHING;
  await sendMorningEmail(send, india('07:30'));
  assert.equal(sent.length, 1);
});

test('the reminder check sends it in the morning, while its switch is on', async (t) => {
  const email = memoryTransport();
  t.after(useTransports({ email, whatsapp: memoryTransport({ ready: false }) }));
  let enabled = true;
  t.mock.method(reminderStore, 'listSettings', async () => [
    { trigger: 'owner_morning', enabled, channels: ['email'] },
  ]);
  t.mock.method(reminderStore, 'listForCheck', async () => []);
  t.mock.method(ownerTodayStore, 'facts', async () => ({ ...NOTHING, payments: 1 }));
  t.mock.method(ownerTodayStore, 'owners', async () => [{ id: 'a-1', name: 'Priya', email: 'p@test.local' }]);
  t.mock.method(notificationStore, 'start', async () => 1);
  t.mock.method(notificationStore, 'finish', async () => {});
  t.mock.method(notificationStore, 'failStuck', async () => []);
  t.mock.method(notificationStore, 'listToRetry', async () => []);

  assert.equal((await runReminders(india('06:30'))).sent, 0);
  assert.equal((await runReminders(india('07:30'))).sent, 1);
  assert.match(email.sent[0].subject, /1 thing needs you/);
  enabled = false;
  assert.equal((await runReminders(india('07:30'))).sent, 0);
});
