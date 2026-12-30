// AOS26: Phone alerts to academies (Academy app #184) on a REAL Postgres: the
// Academy app's route registers phones, the Owner's routes, the Reminder check
// and the Competition clock send, and a stand-in for Google records which phones
// get what (seam 1). Nothing leaves this computer.

import { test, before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { setTimeout as wait } from 'node:timers/promises';
import request from 'supertest';
import { skip, testWorld } from './helpers/world.js';
import { indiaDay, istHourToDate } from '../utils/indiaTime.js';

const DAY = 864e5;
const realFetch = globalThis.fetch;
let world;
let owner;
let ownerId;
let config;
let serviceAccount;
let runReminders;
let news;
let useTransports;
let memoryTransport;

// What Google answers for a phone; any other phone takes the alert.
let refusals = {};
let alerts = [];
const GONE = { status: 404, body: { error: { details: [{ errorCode: 'UNREGISTERED' }] } } };
const BUSY = { status: 503, body: { error: { status: 'UNAVAILABLE' } } };
const answer = (status, body) => new Response(JSON.stringify(body), { status });

async function fakeGoogle(url, options) {
  if (String(url).includes('oauth2')) return answer(200, { access_token: 'tok', expires_in: 3600 });
  const { message } = JSON.parse(options.body);
  alerts.push(message);
  const refusal = refusals[message.token];
  if (refusal === 'slow') return new Promise(() => {});
  return refusal ? answer(refusal.status, refusal.body) : answer(200, { name: 'sent' });
}

before(async () => {
  if (skip) return;
  world = await testWorld('PAL');
  ({ config } = await import('../config/env.js'));
  ({ runReminders } = await import('../services/reminder.service.js'));
  ({ useTransports, memoryTransport } = await import('../services/transport.js'));
  news = await import('../services/competition.messages.js');
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  serviceAccount = JSON.stringify({
    project_id: 'test-project',
    client_email: 'push@test-project.iam.gserviceaccount.com',
    private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }),
  });
  globalThis.fetch = fakeGoogle;
  ownerId = await world.owner();
  owner = world.asOwner(ownerId);
});

beforeEach(() => {
  if (skip) return;
  alerts = [];
  refusals = {};
  config.fcm.serviceAccount = serviceAccount;
  useTransports({ email: world.messages.email, whatsapp: world.messages.whatsapp });
});

after(async () => {
  globalThis.fetch = realFetch;
  await world?.close();
});

let made = 0;
/** Registers a new phone for the academy, through the app's route. Gives its token. */
async function phoneOf(academyId, token = `phone-${world.stamp}-${(made += 1)}`) {
  const res = await world.asAcademy(academyId).put('/phone', { token });
  assert.deepEqual([res.status, res.body], [200, { ok: true }]);
  return token;
}
const got = (token) => alerts.filter((a) => a.token === token);
const remind = async (academyId) => {
  const res = await owner.post(`/academies/${academyId}/reminder`);
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return res.body.sent;
};
const log = async (academyId) =>
  (await owner.get(`/academies/${academyId}/messages`)).body.messages.filter(
    (m) => m.channel === 'phone_alert',
  );
/** An hour in India, `days` from today. */
const india = (hour, days = 0) => istHourToDate(indiaDay(Date.now() + days * DAY), hour);
/** Not awaited by the route, so give it a moment. */
async function until(check) {
  for (let i = 0; i < 200 && !check(); i += 1) await wait(10);
  assert.ok(check(), 'it never came');
}

// ---- The phone and Remind (#186) --------------------------------------------

test('Remind sends an email and one alert that opens Plan', { skip }, async () => {
  const academy = await world.academy();
  const other = await world.academy();
  const phones = [await phoneOf(academy), await phoneOf(academy)];
  const otherPhone = await phoneOf(other);
  const emails = world.messages.email.sent.length;

  const [email, alert] = await remind(academy);
  assert.deepEqual([email.channel, email.status], ['email', 'sent']);
  assert.equal(world.messages.email.sent.length, emails + 1);
  assert.equal(alert.words, 'Phone alert sent to Academy app.');
  for (const phone of phones) {
    assert.equal(got(phone).length, 1);
    assert.deepEqual(got(phone)[0].data, { page: 'plan' });
    assert.match(got(phone)[0].notification.title, /plan ends on/);
    assert.doesNotMatch(got(phone)[0].notification.body, /Hello|Markitech/);
  }
  assert.equal(got(otherPhone).length, 0);
  const rows = await log(academy);
  assert.equal(rows.length, 1, 'one row, however many phones');
  assert.deepEqual([rows[0].status, rows[0].channelWords], ['sent', 'Phone alert']);
});

test('with no phone, no key or a refusal, Remind still sends the email', { skip }, async () => {
  const academy = await world.academy();
  let [email, alert] = await remind(academy);
  assert.equal(email.status, 'sent');
  assert.equal(alert.words, 'Phone alert not sent: no phone gets its alerts yet.');
  assert.deepEqual(await log(academy), []);

  const phone = await phoneOf(academy);
  config.fcm.serviceAccount = '';
  [email, alert] = await remind(academy);
  assert.equal(email.status, 'sent');
  assert.equal(alert.words, "Phone alert not sent: phone alerts aren't set up yet.");
  assert.deepEqual(await log(academy), []);

  config.fcm.serviceAccount = serviceAccount;
  refusals = { [phone]: BUSY };
  [email, alert] = await remind(academy);
  assert.deepEqual([email.status, alert.status], ['sent', 'failed']);
  const [row] = await log(academy);
  assert.deepEqual([row.status, row.canResend], ['failed', false]);
  assert.equal((await owner.post(`/messages/${row.id}/resend`)).status, 409);
});

test('a phone needs a login and a token, and the body never picks the academy', { skip }, async () => {
  const academy = await world.academy();
  const other = await world.academy();
  for (const body of [{}, { token: ' ' }, { token: 5 }, { token: 'x'.repeat(5000) }]) {
    assert.equal((await world.asAcademy(academy).put('/phone', body)).status, 400);
  }
  assert.equal((await request(world.app).put('/api/academy/phone').send({ token: 'x' })).status, 401);
  const token = `body-${world.stamp}`;
  await world.asAcademy(academy).put('/phone', { token, academyId: other });
  await remind(other);
  assert.equal(got(token).length, 0);
  await remind(academy);
  assert.equal(got(token).length, 1);
});

// ---- Alerts follow the login (#188) -------------------------------------------

test('another login moves the phone; a gone phone is forgotten, a busy one is not', { skip }, async () => {
  const academy = await world.academy();
  const other = await world.academy();
  const shared = await phoneOf(academy);
  await phoneOf(other, shared);
  await remind(academy);
  assert.equal(got(shared).length, 0);

  const [gone, busy, good] = [await phoneOf(academy), await phoneOf(academy), await phoneOf(academy)];
  refusals = { [gone]: GONE, [busy]: BUSY };
  assert.equal((await remind(academy))[1].status, 'sent', 'one phone took it');
  await remind(academy);
  assert.deepEqual(
    [gone, busy, good].map((p) => got(p).length),
    [1, 2, 2],
  );
});

test('after a password change only the phone that made it gets alerts', { skip }, async () => {
  const { hashPassword } = await import('../services/password.service.js');
  const academy = await world.academy({ password_hash: await hashPassword('first-password') });
  const [here, left] = [await phoneOf(academy), await phoneOf(academy)];
  const changed = await world.asAcademy(academy).post('/auth/change-password', {
    currentPassword: 'first-password',
    newPassword: 'second-password',
  });
  assert.equal(changed.status, 200, JSON.stringify(changed.body));
  // The app registers again with its fresh login; the old login can't.
  const again = await request(world.app)
    .put('/api/academy/phone')
    .set('Authorization', `Bearer ${changed.body.token}`)
    .send({ token: here });
  assert.equal(again.status, 200);
  await remind(academy);
  assert.deepEqual([got(here).length, got(left).length], [1, 0]);
});

test('a paused login gets no alerts, until it is on again', { skip }, async () => {
  const academy = await world.academy();
  const phone = await phoneOf(academy);
  await world.query('UPDATE academies SET login_paused_at = now() WHERE id = $1', [academy]);
  await remind(academy);
  assert.equal(got(phone).length, 0);
  await world.query('UPDATE academies SET login_paused_at = NULL WHERE id = $1', [academy]);
  await remind(academy);
  assert.equal(got(phone).length, 1);
});

// ---- Plan and limit Reminders (#187) -------------------------------------------

test('each plan and limit Reminder is one alert per plan', { skip }, async () => {
  const noon = india(12, 1);
  const endsIn = (days) => new Date(noon.getTime() + days * DAY).toISOString();
  const cases = [
    [{ plan_ends_at: endsIn(6.5) }, ['days_7']],
    [{ plan_ends_at: endsIn(2.5) }, ['days_3']],
    [{ plan_ends_at: endsIn(0.5) }, ['days_1']],
    [{ plan_ends_at: endsIn(-0.1) }, ['expired']],
    [{ credits_total: 100, credits_used: 85 }, ['usage_80']],
    [{ credits_total: 100, credits_used: 100 }, ['usage_100']],
    [{ student_limit: 1, credits_total: 10, credits_used: 10 }, ['usage_100', 'usage_100'], 1],
  ];
  const all = [];
  for (const [columns, triggers, students = 0] of cases) {
    const academy = await world.academy(columns);
    await world.students(academy, students);
    all.push({ academy, triggers, phone: await phoneOf(academy) });
  }
  await runReminders(noon);
  await runReminders(new Date(noon.getTime() + 3600e3));
  for (const { academy, triggers, phone } of all) {
    assert.deepEqual(
      (await log(academy)).map((m) => m.trigger),
      triggers,
    );
    assert.equal(got(phone).length, triggers.length);
    assert.deepEqual(got(phone)[0].data, { page: 'plan' });
  }
});

test('alerts wait for the day; emails do not', { skip }, async () => {
  const academy = await world.academy({ credits_used: 85 });
  const phone = await phoneOf(academy);
  const emails = async () =>
    (await owner.get(`/academies/${academy}/messages`)).body.messages.filter((m) => m.channel === 'email')
      .length;
  for (const night of [india(8.0, 1), india(20, 1), india(23, 1)]) await runReminders(night);
  await runReminders(new Date(india(9, 1).getTime() - 1000));
  assert.deepEqual([got(phone).length, await emails()], [0, 1]);
  await runReminders(india(9, 2));
  assert.deepEqual([got(phone).length, await emails()], [1, 1]);

  const late = await world.academy({ credits_used: 85 });
  const latePhone = await phoneOf(late);
  await runReminders(new Date(india(20, 1).getTime() - 1000));
  assert.equal(got(latePhone).length, 1, 'a second before 8 pm is still day');
});

test('one switch for both, and no email service is needed', { skip }, async () => {
  const academy = await world.academy({ credits_used: 85 });
  const phone = await phoneOf(academy);
  await owner.put('/settings/reminders/usage_80', { enabled: false });
  try {
    await runReminders(india(12));
  } finally {
    await owner.put('/settings/reminders/usage_80', { enabled: true });
  }
  assert.deepEqual((await owner.get(`/academies/${academy}/messages`)).body.messages, []);

  const off = memoryTransport({ ready: false });
  useTransports({ email: off, whatsapp: off });
  await runReminders(india(12));
  assert.equal(got(phone).length, 1);
});

test(
  'a phone that registers while a Reminder is due gets it; a failed alert stops nobody',
  { skip },
  async () => {
    const first = await world.academy({ credits_used: 85 });
    const second = await world.academy({ credits_used: 85 });
    await runReminders(india(12));
    const [bad, good] = [await phoneOf(first), await phoneOf(second)];
    refusals = { [bad]: BUSY };
    await runReminders(india(13));
    await runReminders(india(14));
    assert.deepEqual([got(bad).length, got(good).length], [1, 1], 'the failed one is not tried again');
    assert.equal((await log(first))[0].status, 'failed');
  },
);

test('a phone that logged out does not use up the alert', { skip }, async () => {
  const academy = await world.academy({ credits_used: 85 });
  const loggedOut = await phoneOf(academy);
  refusals = { [loggedOut]: GONE };
  await runReminders(india(12));
  assert.equal(got(loggedOut).length, 1);
  assert.deepEqual(await log(academy), []);
  const again = await phoneOf(academy);
  await runReminders(india(13));
  assert.equal(got(again).length, 1);
});

test('a failed email keeps its tries while no email service is set up', { skip }, async () => {
  const academy = await world.academy({ credits_used: 85 });
  const off = memoryTransport({ ready: false });
  useTransports({ email: memoryTransport({ fail: 'refused' }), whatsapp: off });
  await runReminders(india(21));
  const tries = async () =>
    (await world.query('SELECT tries FROM notification_logs WHERE academy_id = $1', [academy])).rows;
  const before = await tries();
  assert.equal(before.length, 1);
  useTransports({ email: off });
  await runReminders(india(22));
  assert.deepEqual(await tries(), before);
});

// ---- Competitions (#189, #190, #191) ----------------------------------------------

test('opening registration tells active academies at once, and waits for no one', { skip }, async () => {
  const make = async (columns) => phoneOf(await world.academy(columns));
  const active = await make({});
  const expired = await make({ plan_ends_at: new Date(Date.now() - DAY).toISOString() });
  const unpaid = await make({ status: 'pending_payment', plan_ends_at: null });
  const pausedAcademy = await world.academy();
  const paused = await phoneOf(pausedAcademy);
  await world.query('UPDATE academies SET login_paused_at = now() WHERE id = $1', [pausedAcademy]);
  const emails = world.messages.email.sent.length;

  const id = await world.competition(ownerId);
  await until(() => got(active).length === 1);
  assert.deepEqual(got(active)[0].data, { page: 'competition', competitionId: String(id) });
  assert.match(got(active)[0].notification.title, /registration is open$/);
  assert.equal(world.messages.email.sent.length, emails, 'Phone alert only');

  // The last phone never answers; opening is done all the same (world.competition checks 200).
  const slow = await make({});
  refusals = { [slow]: 'slow' };
  await world.competition(ownerId);
  await until(() => got(slow).length === 1);
  assert.deepEqual(
    [expired, unpaid, paused].map((p) => got(p).length),
    [0, 0, 0],
  );
});

/** A Competition whose entries are [academyId, paid] pairs. */
async function entered(entries, fields) {
  const id = await world.competition(ownerId, fields);
  for (const [academyId, paid] of entries) {
    await world.insert('registrations', {
      competition_id: id,
      student_id: await world.student(academyId),
      academy_id: academyId,
      level: 2,
      slot: 10,
      paid,
    });
  }
  return id;
}
const about = (token, id, page) =>
  got(token).filter((a) => a.data.page === page && a.data.competitionId === String(id));

test('the day before the exam, only academies with unpaid entries are told, once', { skip }, async () => {
  const [owes, paidUp, none] = [await world.academy(), await world.academy(), await world.academy()];
  const id = await entered([
    [owes, false],
    [owes, false],
    [owes, true],
    [paidUp, true],
  ]);
  const free = await entered([[owes, false]], { feePerStudentPaise: 0 });
  // Registered after opening, so only the unpaid alert can reach them.
  const [owesPhone, paidPhone, nonePhone] = [await phoneOf(owes), await phoneOf(paidUp), await phoneOf(none)];
  const unpaid = (token) => about(token, id, 'competition');

  // The exam is 3 days from now.
  for (const early of [india(12, 1), india(8, 2), india(20, 2), india(9, 3)])
    await news.sendUnpaidAlerts(early);
  assert.equal(unpaid(owesPhone).length, 0);
  await news.sendUnpaidAlerts(india(9, 2));
  await news.sendUnpaidAlerts(india(19, 2));
  assert.equal(unpaid(owesPhone).length, 1);
  assert.match(unpaid(owesPhone)[0].notification.title, /^Cup .*: 2 unpaid students$/);
  assert.equal(about(owesPhone, free, 'competition').length, 0, 'a fee of 0 counts as paid');
  assert.deepEqual([unpaid(paidPhone).length, unpaid(nonePhone).length], [0, 0]);
});

test(
  'results out: academies with a paid entry are told once, and old results stay quiet',
  { skip },
  async () => {
    const [paid, owes] = [await world.academy(), await world.academy()];
    const id = await entered([
      [paid, true], // never sat it: Absent
      [owes, false],
    ]);
    const [paidPhone, owesPhone] = [await phoneOf(paid), await phoneOf(owes)];
    const results = (token) => about(token, id, 'competition_results').length;
    await news.sendResultAlerts();
    assert.equal(results(paidPhone), 0);

    await world.query(`UPDATE competitions SET status = 'marked', marked_at = now() WHERE id = $1`, [id]);
    assert.equal((await owner.put(`/competitions/${id}/release`, { at: 'now' })).status, 200);
    await news.sendResultMessages();
    await news.sendResultAlerts();
    await news.sendResultAlerts();
    assert.deepEqual([results(paidPhone), results(owesPhone)], [1, 0]);
    const { rows } = await world.query(
      `SELECT count(*)::int AS n FROM notification_logs WHERE trigger = 'competition_results' AND academy_id = $1`,
      [paid],
    );
    assert.equal(rows[0].n, 1, 'the family still gets its own message');

    await world.query(`DELETE FROM notification_logs WHERE academy_id = $1`, [paid]);
    await world.query(
      `UPDATE competitions SET results_released_at = now() - interval '2 days' WHERE id = $1`,
      [id],
    );
    await news.sendResultAlerts();
    assert.equal(results(paidPhone), 1);
  },
);
