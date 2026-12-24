// AOS26: end-to-end check of the release 1 owner pages against a REAL
// Postgres (all migrations applied). Skipped unless AOS26_DB_TEST=1, so the
// normal `npm test` needs no database.
//
// Run it against a throwaway local database, never the live one:
//   AOS26_DB_TEST=1 DATABASE_URL="postgres://postgres@localhost:5433/aos26dev?sslmode=disable" \
//   DATABASE_SSL=false node --test src/__tests__/db-flow.test.js

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import request from 'supertest';

const skip = process.env.AOS26_DB_TEST !== '1' && 'set AOS26_DB_TEST=1 and DATABASE_URL to run';

// Imported lazily so a skipped run never touches the database code.
let app;
let query;
let pool;
let auth;
let config;
let razorpay;
let OWNER;
const stamp = Date.now() % 1_000_000;

async function setup() {
  ({ query, pool } = await import('../config/db.js'));
  ({ config } = await import('../config/env.js'));
  ({ razorpay } = await import('../services/razorpay.service.js'));
  const { createApp } = await import('../app.js');
  const { signToken } = await import('../middlewares/auth.js');
  const { sessionLookups } = await import('../services/session.service.js');
  const { rows } = await query(
    `INSERT INTO owners (name, email, password_hash) VALUES ('Test owner', $1, 'x') RETURNING id`,
    [`owner${stamp}@test.local`],
  );
  OWNER = rows[0].id;
  sessionLookups.owner = async (id) => (id === OWNER ? new Date('2026-01-01T00:00:00Z') : undefined);
  const token = signToken({ sub: OWNER, role: 'owner' });
  auth = (req) => req.set('Authorization', `Bearer ${token}`);
  app = createApp();
}

const get = (path) => auth(request(app).get(`/api/owner${path}`));
const post = (path, body = {}) => auth(request(app).post(`/api/owner${path}`).send(body));
const put = (path, body = {}) => auth(request(app).put(`/api/owner${path}`).send(body));
const del = (path) => auth(request(app).delete(`/api/owner${path}`));
const today = new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
const paidNow = { paidOn: today, paidBy: 'upi', reference: 'UPI123' };
// The price the website would show: the server's Quote for this purchase.
async function price(params) {
  const r = await get(`/quote?${new URLSearchParams(params)}`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body.quote.amountPaise;
}

after(async () => pool?.end());

test('release 1 owner flow on a real database', { skip }, async (t) => {
  await setup();

  // ---- packages -------------------------------------------------------
  const basic = await post('/packages', {
    name: `Basic ${stamp}`,
    pricePerMonthPaise: 100000,
    studentLimit: 2,
    creditsPerMonth: 500,
  });
  assert.equal(basic.status, 201, JSON.stringify(basic.body));
  assert.equal(basic.body.package.usable, true); // the website lists only usable packages
  const pro = await post('/packages', {
    name: `Pro ${stamp}`,
    pricePerMonthPaise: 300000,
    studentLimit: 10,
    creditsPerMonth: 2000,
  });
  const B = basic.body.package.id;
  const P = pro.body.package.id;
  const addon = await post('/addons', { name: `+500 ${stamp}`, pricePaise: 50000, extraCredits: 500 });
  assert.equal(addon.status, 201);

  // ---- academy with first payment ------------------------------------
  const made = await post('/academies', {
    name: `Flow Academy ${stamp}`,
    ownerName: 'Ravi',
    phone: `9${String(stamp).padStart(9, '1')}`,
    email: `flow${stamp}@test.local`,
    logo: 'data:image/png;base64,iVBORw0KGgo=',
    sendBy: ['email', 'whatsapp'],
    plan: { packageId: B, months: 1, amountPaise: 100000, paidOn: today, paidBy: 'cash' },
  });
  assert.equal(made.status, 201, JSON.stringify(made.body));
  const A = made.body.academy.id;
  assert.equal(made.body.login.sent.length, 2);
  assert.equal(made.body.academy.creditsTotal, 500);

  const one = await get(`/academies/${A}`);
  assert.equal(one.body.academy.hasLogo, true);
  assert.match(one.body.academy.logo, /^data:image\/png/);

  // Two times read a moment apart: the same to within a minute.
  const sameTime = (x, y) => Math.abs(new Date(x) - new Date(y)) < 60_000;

  await t.test('the Quote says when the plan ends, and that is when it ends', async () => {
    const quote = async (params) => (await get(`/quote?${new URLSearchParams(params)}`)).body.quote;
    const first = await quote({ purchase: 'first_plan', packageId: B, months: 1 });
    assert.equal(first.daysLeft, 0);
    assert.ok(sameTime(first.endsAt, one.body.academy.planEndsAt), `${first.endsAt}`);
    const change = await quote({ purchase: 'change_package', academyId: A, packageId: P });
    assert.equal(change.endsAt, null); // a package change keeps the plan's end
    const extra = await quote({ purchase: 'addon', academyId: A, addonId: addon.body.addon.id });
    assert.equal(extra.endsAt, null);
  });

  await t.test('renew: waiting, then marked paid by hand', async () => {
    const shown = await price({ purchase: 'renew', academyId: A, packageId: B, months: 3 });
    assert.equal(shown, 354000);
    const stale = await post(`/academies/${A}/renew`, {
      packageId: B,
      months: 3,
      expectedAmountPaise: 300000,
    });
    assert.equal(stale.status, 409, JSON.stringify(stale.body));
    assert.equal(stale.body.error.code, 'PRICE_CHANGED');
    const r = await post(`/academies/${A}/renew`, { packageId: B, months: 3, expectedAmountPaise: shown });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.equal(r.body.payment.status, 'pending');
    assert.equal(r.body.payment.baseAmountPaise, 300000);
    assert.equal(r.body.payment.gstPaise, 54000);
    assert.equal(r.body.payment.amountPaise, 354000);
    const again = await post(`/academies/${A}/renew`, {
      packageId: B,
      months: 1,
      expectedAmountPaise: 118000,
    });
    assert.equal(again.status, 409); // one waiting renewal at a time
    const before = (await get(`/academies/${A}`)).body.academy;
    const { quote } = (await get(`/quote?purchase=renew&academyId=${A}&packageId=${B}&months=3`)).body;
    assert.ok(quote.daysLeft >= 28, `${quote.daysLeft}`); // the first month has just started
    const paid = await post(`/payments/${r.body.payment.id}/mark-paid`, paidNow);
    assert.equal(paid.status, 200, JSON.stringify(paid.body));
    assert.equal(paid.body.payment.status, 'paid');
    const after = (await get(`/academies/${A}`)).body.academy;
    // Left credits end, new ones are 3 months' worth (no rollover, Figma D-22).
    assert.equal(after.creditsTotal - after.creditsUsed, 1500);
    assert.ok(new Date(after.planEndsAt) > new Date(before.planEndsAt));
    assert.ok(sameTime(quote.endsAt, after.planEndsAt), `${quote.endsAt} ${after.planEndsAt}`);
    const twice = await post(`/payments/${r.body.payment.id}/mark-paid`, paidNow);
    assert.equal(twice.status, 409);
  });

  await t.test('change package now (pays the difference)', async () => {
    const q = await get(`/academies/${A}/change-package/quote?packageId=${P}`);
    assert.equal(q.status, 200, JSON.stringify(q.body));
    assert.ok(q.body.amountPaise > 0);
    const shown = await price({ purchase: 'change_package', academyId: A, packageId: P });
    assert.equal(shown, q.body.amountPaise);
    const c = await post(`/academies/${A}/change-package`, {
      packageId: P,
      when: 'now',
      markPaid: paidNow,
      expectedAmountPaise: shown,
    });
    assert.equal(c.status, 201, JSON.stringify(c.body));
    const a = (await get(`/academies/${A}`)).body.academy;
    assert.equal(a.packageName, `Pro ${stamp}`);
    assert.equal(a.studentLimit, 10);
    const later = await post(`/academies/${A}/change-package`, { packageId: B, when: 'next_renewal' });
    assert.equal(later.status, 200);
    assert.equal((await get(`/academies/${A}`)).body.academy.nextPackageName, `Basic ${stamp}`);
  });

  await t.test('add-on recorded by hand on the Payments page', async () => {
    const before = (await get(`/academies/${A}`)).body.academy;
    const addonId = addon.body.addon.id;
    const shown = await price({ purchase: 'addon', academyId: A, addonId });
    const r = await post('/payments', { academyId: A, addonId, expectedAmountPaise: shown, ...paidNow });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    const a = (await get(`/academies/${A}`)).body.academy;
    assert.equal(a.creditsTotal, before.creditsTotal + 500);
  });

  await t.test('change limits, then undo', async () => {
    const before = (await get(`/academies/${A}`)).body.academy;
    const left = before.creditsTotal - before.creditsUsed;
    const r = await post(`/academies/${A}/limits`, {
      creditsLeft: left + 100,
      studentLimit: 12,
      planEndsOn: '2027-12-31',
      reason: 'Goodwill',
    });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.deepEqual(r.body.changed.sort(), ['credits_total', 'plan_ends_at', 'student_limit']);
    const limits = (await get(`/academies/${A}/limits`)).body;
    const creditChange = limits.changes.find((c) => c.field === 'credits_total');
    assert.equal(creditChange.canUndo, true);
    assert.equal(limits.creditHistory[0].reason, 'owner_change');
    const undo = await post(`/academies/${A}/limits/${creditChange.id}/undo`);
    assert.equal(undo.status, 200, JSON.stringify(undo.body));
    const a = (await get(`/academies/${A}`)).body.academy;
    assert.equal(a.creditsTotal - a.creditsUsed, left);
    const again = await post(`/academies/${A}/limits/${creditChange.id}/undo`);
    assert.equal(again.status, 409);
  });

  await t.test('Razorpay: link, webhook, replay', async () => {
    config.razorpay.keyId = 'rzp_test_x';
    config.razorpay.keySecret = 'secret';
    config.razorpay.webhookSecret = 'whsec';
    razorpay.fetch = async (url) => ({
      ok: true,
      json: async () =>
        url.endsWith('/cancel') ? {} : { id: `plink_${stamp}`, short_url: 'https://rzp.io/i/x' },
    });
    const shown = await price({ purchase: 'renew', academyId: A, packageId: P, months: 1 });
    const r = await post(`/academies/${A}/renew`, { packageId: P, months: 1, expectedAmountPaise: shown });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    const link = await post(`/payments/${r.body.payment.id}/razorpay-link`);
    assert.equal(link.status, 200, JSON.stringify(link.body));
    assert.equal(link.body.payment.razorpayLinkUrl, 'https://rzp.io/i/x');
    const event = {
      event: 'payment_link.paid',
      payload: {
        payment_link: { entity: { id: `plink_${stamp}`, amount_paid: r.body.payment.amountPaise } },
        payment: {
          entity: { id: `pay_${stamp}`, amount: r.body.payment.amountPaise, order_id: `order_${stamp}` },
        },
      },
    };
    const body = JSON.stringify(event);
    const sig = createHmac('sha256', 'whsec').update(body).digest('hex');
    const send = (s) =>
      request(app)
        .post('/api/public/razorpay/webhook')
        .set('Content-Type', 'application/json')
        .set('X-Razorpay-Signature', s)
        .send(body);
    assert.equal((await send('bad')).status, 400);
    const ok = await send(sig);
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    assert.equal(ok.body.result, 'paid');
    assert.equal((await send(sig)).body.result, 'already'); // Razorpay retries are safe
    const p = (await get(`/payments/${r.body.payment.id}`)).body.payment;
    assert.equal(p.status, 'paid');
    assert.equal(p.method, 'razorpay');
  });

  await t.test('payments list and CSV', async () => {
    const list = await get(`/payments?academyId=${A}`);
    assert.equal(list.status, 200);
    assert.ok(list.body.payments.length >= 4);
    const csv = await get(`/payments/export.csv?academyId=${A}`);
    assert.equal(csv.status, 200);
    assert.match(csv.text, /Date,Academy,Purpose/);
    const tab = await get(`/academies/${A}/payments`);
    assert.equal(tab.status, 200);
  });

  let S;
  await t.test('students: add, edit level, new login, delete', async () => {
    const s = await post('/students', {
      academyId: A,
      name: 'Asha',
      fatherName: 'Kumar',
      motherName: 'Lata',
      parentPhone: '9876500001',
      whatsapp: '9876500001',
      level: 0,
      email: `asha${stamp}@test.local`,
      sendBy: ['email'],
    });
    assert.equal(s.status, 201, JSON.stringify(s.body));
    S = s.body.student.id;
    assert.match(s.body.student.rollNo, /^AB\d+$/);
    assert.equal(s.body.student.status, 'waiting_approval');
    assert.equal(s.body.student.hasLogin, false);
    assert.equal(s.body.login, undefined);
    const approved = await post(`/students/${S}/approve`);
    assert.equal(approved.status, 200, JSON.stringify(approved.body));
    assert.equal(approved.body.student.status, 'active');
    assert.equal(approved.body.student.hasLogin, true);
    assert.equal(approved.body.login.username, s.body.student.rollNo);
    assert.ok(approved.body.login.password);
    const e = await put(`/students/${S}`, { ...approved.body.student, level: 2 });
    assert.equal(e.status, 200, JSON.stringify(e.body));
    const one = await get(`/students/${S}`);
    assert.equal(one.body.levelHistory[0].toLevel, 2);
    // Approving emailed (or logged) the login once.
    assert.equal(one.body.messages.length, 1);
    const nl = await post(`/students/${S}/new-login`, { sendBy: [] });
    assert.equal(nl.status, 200);
    const list = await get(`/students?academyId=${A}&level=2`);
    assert.equal(list.body.total, 1);
    assert.equal((await get(`/academies/${A}/students`)).body.students.length, 1);
    assert.equal((await get(`/students/export.csv?academyId=${A}`)).status, 200);
    const d = await del(`/students/${S}`);
    assert.equal(d.status, 204);
    assert.equal((await get(`/students/${S}`)).status, 404);
    // The message about the student stays in the academy's log.
    const msgs = (await get(`/academies/${A}/messages`)).body.messages;
    assert.ok(msgs.some((m) => m.trigger === 'login_details' && m.studentId === null));
  });

  await t.test('question bank', async () => {
    const q = await post('/questions', { level: 1, type: 'add_sub', numbers: [12, -5, 30], answer: 37 });
    assert.equal(q.status, 201, JSON.stringify(q.body));
    assert.equal(
      (await post('/questions', { level: 1, type: 'add_sub', numbers: [12, -5, 30], answer: 37 })).status,
      409,
    );
    assert.equal(
      (await post('/questions', { level: 1, type: 'multiply', numbers: [3, 4], answer: 13 })).status,
      400,
    );
    const div = await post('/questions', { level: 1, type: 'divide', numbers: [10, 4], answer: 2.5 });
    assert.equal(div.status, 201, JSON.stringify(div.body));
    const levels = await get('/questions/levels');
    assert.equal(levels.body.levels.length, 9);
    const found = await get('/questions?level=1&search=37');
    assert.ok(found.body.questions.some((x) => x.id === q.body.question.id));
    const ed = await put(`/questions/${q.body.question.id}`, {
      level: 1,
      type: 'add_sub',
      numbers: [12, -5],
      answer: 7,
    });
    assert.equal(ed.status, 200, JSON.stringify(ed.body));
    assert.equal((await del(`/questions/${q.body.question.id}`)).status, 200);
    await del(`/questions/${div.body.question.id}`);
  });

  await t.test('login pause, reset, dashboard, all assessments, CSV', async () => {
    const p = await post(`/academies/${A}/pause`, { reason: 'Unpaid fees' });
    assert.equal(p.body.academy.loginPausedReason, 'Unpaid fees');
    assert.ok((await get('/academies?status=paused')).body.academies.some((x) => x.id === A));
    assert.equal((await post(`/academies/${A}/unpause`)).body.academy.loginPausedAt, null);
    const nl = await post(`/academies/${A}/new-login`, { sendBy: ['whatsapp'] });
    assert.equal(nl.status, 200);
    assert.equal(nl.body.login.sent[0].status, 'failed'); // WhatsApp not set up yet
    const dash = await get('/dashboard');
    assert.equal(dash.status, 200, JSON.stringify(dash.body));
    assert.ok(dash.body.activeAcademies >= 1);
    const rem = await post(`/academies/${A}/reminder`);
    assert.equal(rem.status, 200, JSON.stringify(rem.body));
    const all = await get('/assessments');
    assert.equal(all.status, 200, JSON.stringify(all.body));
    const csv = await get('/academies/export.csv');
    assert.equal(csv.status, 200);
    assert.equal((await get('/academies/names')).status, 200);
    const retired = await post(`/packages/${B}/retire`);
    assert.ok(retired.body.package.retiredAt);
    assert.equal((await post(`/academies/${A}/renew`, { packageId: B, months: 1 })).status, 400);
  });
});
