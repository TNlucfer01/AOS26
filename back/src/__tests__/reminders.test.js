// AOS26: reminder rules and the revenue date ranges (no database needed).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../app.js';
import { config } from '../config/env.js';
import { planTriggerDue, usageTriggerDue, reminderMessage } from '../services/reminder.service.js';
import { revenueRange } from '../controllers/payment.controller.js';

const DAY = 24 * 60 * 60 * 1000;
const now = new Date('2026-12-12T06:00:00Z');
const inDays = (d) => new Date(now.getTime() + d * DAY);

test('which plan reminder is due', () => {
  assert.equal(planTriggerDue(inDays(10), now), null);
  assert.equal(planTriggerDue(inDays(7), now), 'days_7');
  assert.equal(planTriggerDue(inDays(5), now), 'days_7');
  assert.equal(planTriggerDue(inDays(3), now), 'days_3');
  assert.equal(planTriggerDue(inDays(0.5), now), 'days_1');
  assert.equal(planTriggerDue(inDays(-1), now), 'expired');
});

test('usage alerts at 80% and 100%, none when no limit is set', () => {
  assert.equal(usageTriggerDue(7, 10), null);
  assert.equal(usageTriggerDue(8, 10), 'usage_80');
  assert.equal(usageTriggerDue(10, 10), 'usage_100');
  assert.equal(usageTriggerDue(12, 10), 'usage_100');
  assert.equal(usageTriggerDue(5, 0), null);
});

test('reminder words name the academy and the numbers', () => {
  const academy = { name: 'Sri Abacus', owner_name: 'R. Kumar', plan_ends_at: '2026-12-31T18:29:00Z' };
  const usage = reminderMessage('usage_100', academy, { kind: 'students', used: 20, limit: 20 });
  assert.match(usage.subject, /used all its students/);
  assert.match(usage.text, /20 of 20 students/);
  const plan = reminderMessage('days_3', academy);
  assert.match(plan.text, /ends on 31 Dec 2026/);
  assert.deepEqual(plan.template.params, ['R. Kumar', 'Sri Abacus', '31 Dec 2026']);
  // days_7 is due from 7 days before, so it can go out later: it says the days really left.
  const subject = (now) => reminderMessage('days_7', academy, {}, new Date(now)).subject;
  assert.equal(subject('2026-12-26T09:00:00+05:30'), 'Your Abacus Online plan ends in 5 days');
  assert.equal(subject('2026-12-31T09:00:00+05:30'), 'Your Abacus Online plan ends today');
});

test('revenue ranges: 30 days by default, months for long ranges, custom checked', () => {
  const d30 = revenueRange({});
  assert.equal(d30.range, '30d');
  assert.equal(d30.bucket, 'day');
  assert.equal((new Date(d30.to) - new Date(d30.from)) / DAY, 29);
  assert.equal(revenueRange({ range: '12m' }).bucket, 'month');
  assert.equal(revenueRange({ range: '3m' }).bucket, 'month');
  assert.equal(revenueRange({ range: 'custom', from: '2026-12-01', to: '2026-12-10' }).bucket, 'day');
  assert.throws(() => revenueRange({ range: 'custom', from: '2026-12-10', to: '2026-12-01' }));
  assert.throws(() => revenueRange({ range: '5y' }));
});

test('the outside timer address is off without CRON_SECRET, and needs the right secret', async () => {
  const app = createApp();
  config.reminders.cronSecret = '';
  assert.equal((await request(app).post('/api/public/reminders/run')).status, 404);
  config.reminders.cronSecret = 'a-long-test-secret';
  assert.equal(
    (await request(app).post('/api/public/reminders/run').set('x-cron-secret', 'wrong')).status,
    401,
  );
  config.reminders.cronSecret = '';
});

test('Settings, My account and messages need the owner login', async () => {
  const app = createApp();
  assert.equal((await request(app).get('/api/owner/settings/reminders')).status, 401);
  assert.equal((await request(app).put('/api/owner/account').send({})).status, 401);
  assert.equal((await request(app).post('/api/owner/messages/1/resend')).status, 401);
  assert.equal((await request(app).get('/api/owner/payments/revenue')).status, 401);
});
