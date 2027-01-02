// AOS26: Settings, My account, messages, reminders and the revenue chart
// against a REAL Postgres (migrations up to 008). Skipped unless AOS26_DB_TEST=1.
// Email goes through a test transport (useTransports, D-73), so no email or
// WhatsApp ever leaves this computer.
//
//   AOS26_DB_TEST=1 DATABASE_URL="postgres://postgres@localhost:5433/aos26dev?sslmode=disable" \
//   DATABASE_SSL=false node --test src/__tests__/db-settings.test.js

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';

const skip = process.env.AOS26_DB_TEST !== '1' && 'set AOS26_DB_TEST=1 and DATABASE_URL to run';
const stamp = Date.now() % 1_000_000;
let app;
let query;
let pool;
let config;
let auth;
let OWNER;
let sent; // what the test email transport received
let undoTransports = () => {};

async function setup() {
  ({ query, pool } = await import('../config/db.js'));
  ({ config } = await import('../config/env.js'));
  const { createApp } = await import('../app.js');
  const { signToken } = await import('../middlewares/auth.js');
  const { sessionLookups } = await import('../services/session.service.js');
  const { hashPassword } = await import('../services/password.service.js');
  const { useTransports } = await import('../services/transport.js');
  const { rows } = await query(
    `INSERT INTO owners (name, email, password_hash, password_changed_at)
     VALUES ('Test owner', $1, $2, '2026-01-01') RETURNING id`,
    [`settings-owner${stamp}@test.local`, await hashPassword('old-password-1')],
  );
  OWNER = rows[0].id;
  sessionLookups.owner = async (id) => (id === OWNER ? new Date('2026-01-01T00:00:00Z') : undefined);
  auth = (req) => req.set('Authorization', `Bearer ${signToken({ sub: OWNER, role: 'owner' })}`);
  app = createApp();
  // Email through a test transport that keeps each message; a subject of
  // "Please fail" is refused. WhatsApp stays off (WHATSAPP_PROVIDER=none).
  config.whatsapp.provider = 'none';
  sent = [];
  undoTransports = useTransports({
    email: {
      ready: true,
      notReady: '',
      async send(message) {
        if (message.subject === 'Please fail') throw new Error('Test email refused (HTTP 500): fake failure');
        sent.push(message);
      },
    },
  });
}

const get = (path) => auth(request(app).get(`/api/owner${path}`));
const post = (path, body = {}) => auth(request(app).post(`/api/owner${path}`).send(body));
const put = (path, body = {}) => auth(request(app).put(`/api/owner${path}`).send(body));

after(async () => {
  undoTransports();
  await pool?.end();
});

test('settings, account, messages, reminders and revenue on a real database', { skip }, async (t) => {
  await setup();
  const phone = `9${String(stamp).padStart(9, '0')}`;
  const { rows } = await query(
    `INSERT INTO academies (name, owner_name, phone, email, status, student_limit, credits_total, credits_used, plan_ends_at)
     VALUES ($1, 'Asha', $2, $3, 'active', 10, 100, 85, now() + interval '2 days') RETURNING id`,
    [`Reminder Academy ${stamp}`, phone, `rem${stamp}@test.local`],
  );
  const A = Number(rows[0].id);

  await t.test('Settings: list and switch a reminder off and on', async () => {
    const list = await get('/settings/reminders');
    assert.equal(list.status, 200, JSON.stringify(list.body));
    assert.deepEqual(
      list.body.reminders.map((r) => r.trigger),
      ['usage_80', 'usage_100', 'days_7', 'days_3', 'days_1', 'expired', 'owner_morning'],
    );
    assert.deepEqual(list.body.channelsReady, { email: true, whatsapp: false });
    assert.equal((await put('/settings/reminders/days_7', { enabled: false })).body.reminder.enabled, false);
    assert.equal((await put('/settings/reminders/days_7', { enabled: true })).body.reminder.enabled, true);
    assert.equal((await put('/settings/reminders/nope', { enabled: true })).status, 404);
    assert.equal((await put('/settings/reminders/days_7', { enabled: 'yes' })).status, 400);
  });

  await t.test('Check now sends due reminders once, and only by email (WhatsApp is off)', async () => {
    await put('/settings/reminders/usage_80', { enabled: false }); // switched off: not sent
    const first = await post('/settings/reminders/run');
    assert.equal(first.status, 200, JSON.stringify(first.body));
    assert.deepEqual(first.body.summary.skippedChannels, ['whatsapp']);
    const mine = sent.filter((m) => m.to === `rem${stamp}@test.local`);
    assert.equal(mine.length, 1, 'only the 3-day plan reminder');
    assert.match(mine[0].subject, /ends in 2 days/, 'the days really left');
    await post('/settings/reminders/run');
    assert.equal(sent.filter((m) => m.to === `rem${stamp}@test.local`).length, 1, 'not sent twice');
    await put('/settings/reminders/usage_80', { enabled: true });
    await post('/settings/reminders/run');
    const after80 = sent.filter((m) => m.to === `rem${stamp}@test.local`);
    assert.equal(after80.length, 2);
    assert.match(after80[1].subject, /80% of its credits/);
    const log = await get(`/academies/${A}/messages`);
    assert.equal(log.body.messages.filter((m) => m.status === 'sent').length, 2);
  });

  await t.test('Send message, then Resend after it fails', async () => {
    const bad = await post(`/academies/${A}/messages`, { channels: ['email'], subject: '', text: 'Hi' });
    assert.equal(bad.status, 400);
    const failed = await post(`/academies/${A}/messages`, {
      channels: ['email'],
      subject: 'Please fail',
      text: 'Hello from Markitech',
    });
    assert.equal(failed.status, 200, JSON.stringify(failed.body));
    assert.equal(failed.body.sent[0].status, 'failed');
    const log = await get(`/academies/${A}/messages`);
    const row = log.body.messages.find((m) => m.subject === 'Please fail');
    assert.equal(row.canResend, true);
    assert.equal(row.text, 'Hello from Markitech', 'the owner can read what was sent');
    await query(`UPDATE notification_logs SET subject = 'Now works' WHERE id = $1`, [row.id]);
    const again = await post(`/messages/${row.id}/resend`);
    assert.equal(again.status, 200, JSON.stringify(again.body));
    assert.equal(again.body.sent.status, 'sent');
    assert.equal((await post(`/messages/${row.id}/resend`)).status, 409, 'already sent');
  });

  await t.test('a login message is never kept, so it cannot be resent', async () => {
    const { rows: r } = await query(
      `INSERT INTO notification_logs (academy_id, trigger, channel, recipient, status)
       VALUES ($1, 'login_details', 'email', 'x@test.local', 'failed') RETURNING id`,
      [A],
    );
    const res = await post(`/messages/${r[0].id}/resend`, { recipient: 'new@test.local' });
    assert.equal(res.status, 409);
    assert.match(res.body.error.message, /Send login/);
  });

  await t.test(
    'Resend with updated recipient updates only the log, keeping academy and student emails',
    async () => {
      const { rows: stuRows } = await query(
        `INSERT INTO students (academy_id, name, level, roll_no, parent_phone, email, status)
       VALUES ($1, 'Riya', 1, $2, '9876500001', $3, 'active') RETURNING id`,
        [A, `SET${stamp}`, `stu${stamp}@test.local`],
      );
      const stuId = Number(stuRows[0].id);
      const { rows: logRows } = await query(
        `INSERT INTO notification_logs (academy_id, student_id, trigger, channel, recipient, subject, body, status)
       VALUES ($1, $2, 'owner_message', 'email', 'typo@test.local', 'Fee notice', 'Hello', 'failed') RETURNING id`,
        [A, stuId],
      );
      const msgId = Number(logRows[0].id);

      const bad = await post(`/messages/${msgId}/resend`, { recipient: 'not-valid' });
      assert.equal(bad.status, 400);
      assert.equal(bad.body.error.field, 'recipient');

      const ok = await post(`/messages/${msgId}/resend`, { recipient: `updated${stamp}@test.local` });
      assert.equal(ok.status, 200, JSON.stringify(ok.body));
      assert.equal(ok.body.sent.status, 'sent');
      assert.equal(ok.body.sent.to, `updated${stamp}@test.local`);

      const msgRow = (await query(`SELECT recipient, status FROM notification_logs WHERE id = $1`, [msgId]))
        .rows[0];
      assert.equal(msgRow.recipient, `updated${stamp}@test.local`);
      assert.equal(msgRow.status, 'sent');

      const acadRow = (await query(`SELECT email FROM academies WHERE id = $1`, [A])).rows[0];
      assert.equal(acadRow.email, `rem${stamp}@test.local`);

      const stuRow = (await query(`SELECT email FROM students WHERE id = $1`, [stuId])).rows[0];
      assert.equal(stuRow.email, `stu${stamp}@test.local`);
    },
  );

  await t.test('My account: save details and change the password', async () => {
    const saved = await put('/account', {
      name: 'Markitech owner',
      email: `New${stamp}@Test.local`,
      phone: '+91 98400 00000',
    });
    assert.equal(saved.status, 200, JSON.stringify(saved.body));
    assert.equal(saved.body.owner.email, `new${stamp}@test.local`);
    assert.equal(saved.body.owner.phone, '9840000000');
    const wrong = await post('/account/password', {
      currentPassword: 'nope',
      newPassword: 'new-password-22',
    });
    assert.equal(wrong.status, 400);
    const ok = await post('/account/password', {
      currentPassword: 'old-password-1',
      newPassword: 'new-password-22',
    });
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    assert.ok(ok.headers['set-cookie']?.[0].startsWith('aos26_session='), 'this browser gets a new login');
  });

  await t.test('Revenue chart: money per day for 30 days, per month for 12 months', async () => {
    await query(
      `INSERT INTO payments (academy_id, purpose, amount_paise, status, method, recorded_by_owner_id, paid_at)
       VALUES ($1, 'renew', 150000, 'paid', 'manual', $2, now())`,
      [A, OWNER],
    );
    const days = await get(`/payments/revenue?academyId=${A}`);
    assert.equal(days.status, 200, JSON.stringify(days.body));
    assert.equal(days.body.bucket, 'day');
    assert.equal(days.body.points.length, 30);
    assert.equal(days.body.totalPaise, 150000);
    const months = await get(`/payments/revenue?range=12m&academyId=${A}`);
    assert.equal(months.body.bucket, 'month');
    assert.ok(months.body.points.length >= 12);
    assert.equal(months.body.totalPaise, 150000);
    assert.equal((await get('/payments/revenue?range=custom&from=2026-12-10&to=2026-12-01')).status, 400);
  });
});
