// AOS26: payment settlement on a REAL Postgres (all migrations applied).
// Checks the one Payment door through the API: a competition fee paid
// online, a payment paid after what it bought no longer applies ("needs a
// look"), and a waiting payment cancelled when its registrations go.
// Skipped unless AOS26_DB_TEST=1.
//
// Run it against a throwaway local database, never the live one:
//   AOS26_DB_TEST=1 DATABASE_URL="postgres://postgres@localhost:5433/aos26dev?sslmode=disable" \
//   DATABASE_SSL=false node --test src/__tests__/db-payments.test.js

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import request from 'supertest';

const skip = process.env.AOS26_DB_TEST !== '1' && 'set AOS26_DB_TEST=1 and DATABASE_URL to run';

let app;
let query;
let pool;
let signToken;
let OWNER;
const stamp = Date.now() % 1_000_000;
let linkNo = 0;
let linksRefused = false; // Razorpay is down for new links
let whileMakingLink = null; // async (paymentId) => {}: what happens while Razorpay makes a link
const cancelled = [];
const references = []; // the reference_id of every link asked for
const callbacks = []; // where each link goes after paying
const paidOrders = new Map(); // order id -> the paise Razorpay took

async function setup() {
  ({ query, pool } = await import('../config/db.js'));
  const { config } = await import('../config/env.js');
  const { razorpay } = await import('../services/razorpay.service.js');
  const { createApp } = await import('../app.js');
  ({ signToken } = await import('../middlewares/auth.js'));
  const { sessionLookups } = await import('../services/session.service.js');
  OWNER = (
    await query(
      `INSERT INTO owners (name, email, password_hash) VALUES ('Pay owner', $1, 'x') RETURNING id`,
      [`payowner${stamp}@test.local`],
    )
  ).rows[0].id;
  sessionLookups.owner = async (id) => (id === OWNER ? new Date('2026-01-01T00:00:00Z') : undefined);
  const token = signToken({ sub: OWNER, role: 'owner' });
  ownerAuth = (req) => req.set('Authorization', `Bearer ${token}`);
  config.razorpay.keyId = 'rzp_test_x';
  config.razorpay.keySecret = 'secret';
  config.razorpay.webhookSecret = 'whsec';
  // A fake Razorpay: every new link gets its own id; cancels are noted.
  razorpay.fetch = async (url, opts = {}) => {
    if (url.includes('/orders/')) {
      const orderId = url.split('/').at(-2);
      const amount = paidOrders.get(orderId);
      const items = [{ id: `pay_no_${orderId}`, status: 'failed', amount: 1 }];
      if (amount) items.push({ id: `pay_${orderId}`, status: 'captured', amount });
      return { ok: true, json: async () => ({ items }) };
    }
    if (url.endsWith('/orders')) {
      linkNo += 1;
      return { ok: true, json: async () => ({ id: `order_${stamp}_${linkNo}` }) };
    }
    if (opts.method === 'GET') {
      // How a link stands: still open (webhooks pay links in these tests).
      return { ok: true, json: async () => ({ id: url.split('/').at(-1), status: 'created', payments: [] }) };
    }
    if (url.endsWith('/cancel')) {
      cancelled.push(url.split('/').at(-2));
      return { ok: true, json: async () => ({}) };
    }
    if (linksRefused) {
      return { ok: false, status: 500, json: async () => ({ error: { description: 'down' } }) };
    }
    references.push(JSON.parse(opts.body).reference_id);
    callbacks.push(JSON.parse(opts.body).callback_url);
    await whileMakingLink?.(Number(JSON.parse(opts.body).notes.aos26_payment_id));
    linkNo += 1;
    return {
      ok: true,
      json: async () => ({ id: `plink_${stamp}_${linkNo}`, short_url: `https://rzp.io/i/${linkNo}` }),
    };
  };
  app = createApp();
}

let ownerAuth;
const owner = {
  get: (path) => ownerAuth(request(app).get(`/api/owner${path}`)),
  post: (path, body = {}) => ownerAuth(request(app).post(`/api/owner${path}`).send(body)),
};
function academyApi(academyId, sub = academyId) {
  const token = signToken({ sub, role: 'academy', academyId });
  const as = (req) => req.set('Authorization', `Bearer ${token}`);
  return {
    get: (path) => as(request(app).get(`/api/academy${path}`)),
    post: (path, body = {}) => as(request(app).post(`/api/academy${path}`).send(body)),
    put: (path, body = {}) => as(request(app).put(`/api/academy${path}`).send(body)),
    del: (path) => as(request(app).delete(`/api/academy${path}`)),
  };
}

/** Razorpay's "order paid" webhook, for the Academy app's checkout. */
const orderWebhook = (orderId, amountPaise) =>
  sendWebhook({
    event: 'order.paid',
    payload: {
      order: { entity: { id: orderId } },
      payment: { entity: { id: `pay_${orderId}`, order_id: orderId, amount: amountPaise } },
    },
  });

/** Razorpay's "link paid" webhook. */
const payWebhook = (linkId, amountPaise) =>
  sendWebhook({
    event: 'payment_link.paid',
    payload: {
      payment_link: { entity: { id: linkId, amount_paid: amountPaise } },
      payment: { entity: { id: `pay_${linkId}`, amount: amountPaise } },
    },
  });

/** A webhook signed like the real one. */
function sendWebhook(event) {
  const body = JSON.stringify(event);
  const sig = createHmac('sha256', 'whsec').update(body).digest('hex');
  return request(app)
    .post('/api/public/razorpay/webhook')
    .set('Content-Type', 'application/json')
    .set('X-Razorpay-Signature', sig)
    .send(body);
}

async function makeAcademy(n, extra = '') {
  return Number(
    (
      await query(
        `INSERT INTO academies (name, owner_name, phone, email, status, plan_ends_at ${extra ? ', student_limit' : ''})
         VALUES ($1, 'Ravi', $2, $3, 'active', now() + interval '30 days' ${extra ? ', 10' : ''}) RETURNING id`,
        [
          `Pay Academy ${stamp}-${n}`,
          `7${String(stamp * 10 + n).padStart(9, '3')}`,
          `pay${stamp}${n}@test.local`,
        ],
      )
    ).rows[0].id,
  );
}

async function makeStudents(academyId, count, from = 0) {
  const ids = [];
  for (let i = from; i < from + count; i += 1) {
    ids.push(
      Number(
        (
          await query(
            `INSERT INTO students (academy_id, name, level, roll_no, status)
             VALUES ($1, $2, 1, $3, 'active') RETURNING id`,
            [academyId, `Kid ${i}`, `PAY${stamp}${academyId}${i}`],
          )
        ).rows[0].id,
      ),
    );
  }
  return ids;
}

async function openCompetition() {
  const { LEVELS } = await import('../services/question.rules.js');
  for (const level of LEVELS) {
    await query(
      `INSERT INTO questions (level, type, numbers, answer)
       SELECT $1, 'add_sub', ARRAY[1, 2], 3 WHERE NOT EXISTS (SELECT 1 FROM questions WHERE level = $1)`,
      [level],
    );
  }
  const day = new Date(Date.now() + 3 * 864e5 + 5.5 * 3600e3).toISOString().slice(0, 10);
  const made = await owner.post('/competitions', {
    name: `Pay Cup ${stamp}-${linkNo}`,
    questionCount: 1,
    examDay: day,
    fromHour: 10,
    toHour: 12,
    timeLimitMinutes: 30,
    seats: 50,
    feePerStudentPaise: 11800, // ₹118: ₹100 + ₹18 GST
  });
  assert.equal(made.status, 201, JSON.stringify(made.body));
  const C = made.body.competition.id;
  assert.equal((await owner.post(`/competitions/${C}/open`)).status, 200);
  return C;
}

async function register(api, C, studentIds) {
  const r = await api.post(`/competitions/${C}/registrations`, {
    registrations: studentIds.map((studentId) => ({ studentId, slot: 10 })),
  });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return (
    await query(
      `SELECT id FROM registrations WHERE competition_id = $1 AND student_id = ANY($2::bigint[]) ORDER BY id`,
      [C, studentIds],
    )
  ).rows.map((x) => Number(x.id));
}

const paymentRow = async (id) => (await query(`SELECT * FROM payments WHERE id = $1`, [id])).rows[0];

after(async () => pool?.end());

test('payment settlement on a real database', { skip }, async (t) => {
  await setup();

  await t.test('an academy pays a competition fee online; GST is split out of the total', async () => {
    const A = await makeAcademy(1);
    const api = academyApi(A);
    const C = await openCompetition();
    const regIds = await register(api, C, await makeStudents(A, 2));

    const pay = await api.post(`/competitions/${C}/pay`, { registrationIds: regIds });
    assert.equal(pay.status, 200, JSON.stringify(pay.body));
    assert.equal(pay.body.amountPaise, 23600);
    const p = await paymentRow(pay.body.paymentId);
    assert.equal(p.status, 'pending');
    assert.equal(p.method, 'razorpay');
    assert.equal(p.base_amount_paise + p.gst_paise, 23600);
    assert.equal(p.gst_paise, 3600);

    const hook = await payWebhook(p.razorpay_link_id, 23600);
    assert.equal(hook.body.result, 'paid');
    assert.equal((await paymentRow(p.id)).status, 'paid');
    const paid = await query(`SELECT bool_and(paid) AS all FROM registrations WHERE id = ANY($1::bigint[])`, [
      regIds,
    ]);
    assert.equal(paid.rows[0].all, true);
    assert.equal((await payWebhook(p.razorpay_link_id, 23600)).body.result, 'already');
  });

  await t.test('competition routes act for the token academyId, never its sub (#2)', async () => {
    const A = await makeAcademy(8);
    const B = await makeAcademy(9);
    // The academy login (#3) signs sub as the login, so sub is not the academy here.
    const api = academyApi(A, `user-of-${A}`);
    const C = await openCompetition();
    const [mine] = await makeStudents(A, 1, 80);
    const [theirs] = await makeStudents(B, 1, 90);

    const list = await api.get('/competitions');
    assert.equal(list.status, 200, JSON.stringify(list.body));
    assert.ok(list.body.competitions.some((c) => c.id === C));

    const [myReg] = await register(api, C, [mine]);
    const regTheirs = await api.post(`/competitions/${C}/registrations`, {
      registrations: [{ studentId: theirs, slot: 10 }],
    });
    assert.equal(regTheirs.status, 403, JSON.stringify(regTheirs.body));
    const [theirReg] = await register(academyApi(B), C, [theirs]);

    assert.equal((await api.put(`/competitions/${C}/registrations/${myReg}`, { slot: 11 })).status, 200);
    assert.equal((await api.put(`/competitions/${C}/registrations/${theirReg}`, { slot: 11 })).status, 404);

    const payTheirs = await api.post(`/competitions/${C}/pay`, { registrationIds: [theirReg] });
    assert.equal(payTheirs.status, 409, JSON.stringify(payTheirs.body));
    assert.equal(payTheirs.body.error.code, 'INVALID_REGISTRATIONS');
    const pay = await api.post(`/competitions/${C}/pay`, { registrationIds: [myReg] });
    assert.equal(pay.status, 200, JSON.stringify(pay.body));
    assert.equal(Number((await paymentRow(pay.body.paymentId)).academy_id), A);

    assert.equal((await api.del(`/competitions/${C}/registrations/${theirReg}`)).status, 404);
    assert.equal((await api.del(`/competitions/${C}/registrations/${myReg}`)).status, 204);
    const left = await query(`SELECT id FROM registrations WHERE competition_id = $1 ORDER BY id`, [C]);
    assert.deepEqual(
      left.rows.map((r) => Number(r.id)),
      [theirReg],
      "the other academy's entry is untouched",
    );

    // A token without an academyId reaches no academy route. Since the academy
    // login (app #3) the session check looks the academy up by academyId, so
    // such a token is refused as an ended session (401) before the role check.
    const noAcademy = signToken({ sub: String(A), role: 'academy' });
    const refused = await request(app)
      .get('/api/academy/competitions')
      .set('Authorization', `Bearer ${noAcademy}`);
    assert.equal(refused.status, 401, JSON.stringify(refused.body));
    assert.equal(refused.body.error.code, 'SESSION_EXPIRED');
  });

  await t.test('withdrawing a registration cancels its waiting payment and link', async () => {
    const A = await makeAcademy(2);
    const api = academyApi(A);
    const C = await openCompetition();
    const regIds = await register(api, C, await makeStudents(A, 2));
    const pay = await api.post(`/competitions/${C}/pay`, { registrationIds: regIds });
    assert.equal(pay.status, 200, JSON.stringify(pay.body));
    const before = await paymentRow(pay.body.paymentId);

    assert.equal((await api.del(`/competitions/${C}/registrations/${regIds[0]}`)).status, 204);
    const p = await paymentRow(pay.body.paymentId);
    assert.equal(p.status, 'failed');
    assert.ok(cancelled.includes(before.razorpay_link_id), 'the Razorpay link is cancelled');
    const left = await query(`SELECT payment_id FROM registrations WHERE id = $1`, [regIds[1]]);
    assert.equal(left.rows[0].payment_id, null, 'the other student can be paid for again');

    // If Razorpay still takes the money, it is kept as paid but flagged, and adds nothing.
    const late = await payWebhook(before.razorpay_link_id, before.amount_paise);
    assert.equal(late.body.result, 'needs_look');
    const after = await paymentRow(p.id);
    assert.equal(after.status, 'paid');
    assert.match(after.note, /^Needs a look/);
    const stillUnpaid = await query(`SELECT paid FROM registrations WHERE id = $1`, [regIds[1]]);
    assert.equal(stillUnpaid.rows[0].paid, false);
  });

  await t.test('a new competition fee never leaves an old link that counts as paid', async () => {
    const A = await makeAcademy(15);
    const api = academyApi(A);
    const C = await openCompetition();
    const regIds = await register(api, C, await makeStudents(A, 1));
    const pay = async () =>
      paymentRow((await api.post(`/competitions/${C}/pay`, { registrationIds: regIds })).body.paymentId);
    const { competition: c } = (await owner.get(`/competitions/${C}`)).body;
    const { competitionStore } = await import('../models/competition.model.js');
    const changeFee = (feePerStudentPaise) =>
      competitionStore.update(C, {
        name: c.name,
        description: c.description,
        questionCount: c.questionCount,
        examOpensAt: c.examOpensAt,
        examClosesAt: c.examClosesAt,
        timeLimitMinutes: c.timeLimitMinutes,
        seats: c.seats,
        feePerStudentPaise,
      });

    const first = await pay();
    await assert.rejects(changeFee(20000), { status: 409, code: 'FEE_LOCKED' });
    const shown = (await owner.get(`/competitions/${C}`)).body.competition.actions.changeFee;
    assert.equal(shown.reason, "Fee can't change while a payment is waiting.");
    await changeFee(11800); // the same fee: other details can still be saved

    // A failed try leaves the link open on Razorpay.
    await query(`UPDATE payments SET status = 'failed' WHERE id = $1`, [first.id]);
    await changeFee(20000);
    assert.equal((await payWebhook(first.razorpay_link_id, 11800)).body.result, 'needs_look');
    const { rows } = await query(`SELECT paid FROM registrations WHERE id = $1`, [regIds[0]]);
    assert.equal(rows[0].paid, false);
    assert.equal((await pay()).amount_paise, 20000, 'the next link asks for the new fee');
  });

  await t.test('the same payment id never gives Razorpay the same reference twice', async () => {
    const { razorpay } = await import('../services/razorpay.service.js');
    const p = { paymentId: 31, amountPaise: 100, description: 'x', academy: { phone: '9' } };
    await razorpay.createLink(p);
    await razorpay.createLink(p);
    const [one, two] = references.slice(-2);
    assert.match(one, /^aos26-payment-31-/);
    assert.notEqual(one, two);
    assert.ok(one.length <= 40, 'Razorpay allows 40 characters');
  });

  await t.test('an add-on paid online after the plan ended is kept but adds nothing', async () => {
    const A = await makeAcademy(3);
    const addon = await owner.post('/addons', {
      name: `+100 ${stamp}`,
      pricePaise: 11800,
      extraCredits: 100,
    });
    assert.equal(addon.status, 201, JSON.stringify(addon.body));
    const q = await owner.get(`/quote?purchase=addon&academyId=${A}&addonId=${addon.body.addon.id}`);
    assert.equal(q.status, 200, JSON.stringify(q.body));
    assert.equal(q.body.quote.amountPaise, 13924); // 11800 + 18% GST
    const buy = await owner.post(`/academies/${A}/addons`, {
      addonId: addon.body.addon.id,
      expectedAmountPaise: q.body.quote.amountPaise,
    });
    assert.equal(buy.status, 201, JSON.stringify(buy.body));
    const link = await owner.post(`/payments/${buy.body.payment.id}/razorpay-link`);
    assert.equal(link.status, 200, JSON.stringify(link.body));
    const p = await paymentRow(buy.body.payment.id);

    await query(`UPDATE academies SET plan_ends_at = now() - interval '1 day' WHERE id = $1`, [A]);
    const hook = await payWebhook(p.razorpay_link_id, p.amount_paise);
    assert.equal(hook.body.result, 'needs_look');
    const after = await paymentRow(p.id);
    assert.equal(after.status, 'paid');
    assert.match(after.note, /^Needs a look/);
    const a = (await query(`SELECT credits_total FROM academies WHERE id = $1`, [A])).rows[0];
    assert.equal(a.credits_total, 0);
  });

  // #53: a package with fewer student places. Big (10 places) -> Small (2 places, dearer).
  async function onBigPackage(n) {
    const A = await makeAcademy(n);
    const { rows } = await query(
      `INSERT INTO packages (name, price_per_month_paise, student_limit, credits_per_month, sort_order)
       VALUES ($1, 100000, 10, 500, $3), ($2, 200000, 2, 800, $3 + 1) RETURNING id`,
      [`Big ${stamp}-${n}`, `Small ${stamp}-${n}`, 80 + n * 2],
    );
    const [big, small] = rows.map((r) => Number(r.id));
    await query(
      `INSERT INTO subscriptions (academy_id, package_id, months, price_per_month_paise, total_paise, starts_at, ends_at)
       VALUES ($1, $2, 1, 100000, 100000, now() - interval '1 day', now() + interval '30 days')`,
      [A, big],
    );
    await query(`UPDATE academies SET student_limit = 10 WHERE id = $1`, [A]);
    return { A, big, small };
  }
  const changeQuote = (A, packageId) =>
    owner.get(`/quote?purchase=change_package&academyId=${A}&packageId=${packageId}`);

  await t.test('a package change is refused when the students do not fit the new package', async () => {
    const { A, small } = await onBigPackage(6);
    await makeStudents(A, 3);
    const q = await changeQuote(A, small);
    assert.equal(q.status, 200, JSON.stringify(q.body));
    assert.equal(q.body.quote.studentsFit, false);
    const r = await owner.post(`/academies/${A}/change-package`, {
      packageId: small,
      when: 'now',
      expectedAmountPaise: q.body.quote.amountPaise,
    });
    assert.equal(r.status, 409, JSON.stringify(r.body));
    assert.equal(r.body.error.code, 'STUDENTS_DONT_FIT');
    assert.match(r.body.error.message, /make students inactive first/);
    const waiting = await query(`SELECT count(*)::int AS n FROM payments WHERE academy_id = $1`, [A]);
    assert.equal(waiting.rows[0].n, 0);
  });

  await t.test('a package change paid after students were added is flagged and changes nothing', async () => {
    const { A, big, small } = await onBigPackage(7);
    await makeStudents(A, 1);
    const q = await changeQuote(A, small);
    assert.equal(q.body.quote.studentsFit, true);
    assert.ok(q.body.quote.amountPaise > 0, JSON.stringify(q.body));
    const r = await owner.post(`/academies/${A}/change-package`, {
      packageId: small,
      when: 'now',
      expectedAmountPaise: q.body.quote.amountPaise,
    });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.equal(r.body.payment.status, 'pending');
    const link = await owner.post(`/payments/${r.body.payment.id}/razorpay-link`);
    assert.equal(link.status, 200, JSON.stringify(link.body));
    const p = await paymentRow(r.body.payment.id);

    await makeStudents(A, 2, 1); // now 3 students; the new package has 2 places
    const hook = await payWebhook(p.razorpay_link_id, p.amount_paise);
    assert.equal(hook.body.result, 'needs_look');
    const after = await paymentRow(p.id);
    assert.equal(after.status, 'paid');
    assert.match(after.note, /more students were added/);
    const sub = await query(
      `SELECT package_id FROM subscriptions WHERE academy_id = $1 ORDER BY starts_at DESC, id DESC LIMIT 1`,
      [A],
    );
    assert.equal(Number(sub.rows[0].package_id), big);
    const a = (await query(`SELECT student_limit FROM academies WHERE id = $1`, [A])).rows[0];
    assert.equal(a.student_limit, 10);
  });

  // Every new payment gets its link through one door (openWithPaymentLink), so
  // each way of buying is checked against the same two failures.
  const linkedPurchases = {
    'first payment': async (n) => {
      const { big } = await onBigPackage(n);
      const A = await makeAcademy(n + 1);
      await query(`UPDATE academies SET status = 'pending_payment', plan_ends_at = NULL WHERE id = $1`, [A]);
      const body = { packageId: big, months: 1, amountPaise: 118000 };
      return { A, buy: () => owner.post(`/academies/${A}/first-payment-link`, body) };
    },
    renewal: async (n) => {
      const { A } = await onBigPackage(n);
      const body = { months: 1, expectedAmountPaise: 118000 };
      return { A, buy: (more) => academyApi(A).post('/plan/renew', { ...body, ...more }) };
    },
    'add-on': async (n) => {
      const A = await makeAcademy(n);
      const addon = await owner.post('/addons', {
        name: `+${n} ${stamp}`,
        pricePaise: 10000,
        extraCredits: 100,
      });
      const body = { addonId: addon.body.addon.id, expectedAmountPaise: 11800 };
      return { A, buy: (more) => academyApi(A).post('/plan/addons', { ...body, ...more }) };
    },
    'competition fee': async (n) => {
      const A = await makeAcademy(n);
      const C = await openCompetition();
      const registrationIds = await register(academyApi(A), C, await makeStudents(A, 1));
      return { A, buy: (more) => academyApi(A).post(`/competitions/${C}/pay`, { registrationIds, ...more }) };
    },
  };
  const paymentsOf = async (A) =>
    (await query(`SELECT * FROM payments WHERE academy_id = $1 ORDER BY id`, [A])).rows;

  let nextAcademy = 20;
  for (const [name, setUp] of Object.entries(linkedPurchases)) {
    await t.test(
      `${name}: Razorpay is down, so no payment is left waiting and it can be tried again`,
      async () => {
        const { A, buy } = await setUp((nextAcademy += 2));
        linksRefused = true;
        try {
          const res = await buy();
          assert.equal(res.status, 502, JSON.stringify(res.body));
        } finally {
          linksRefused = false;
        }
        assert.deepEqual(
          (await paymentsOf(A)).map((p) => [p.status, p.razorpay_link_id]),
          [['failed', null]],
        );
        const again = await buy();
        assert.ok(again.status < 300, JSON.stringify(again.body));
        assert.equal((await paymentsOf(A)).at(-1).status, 'pending');
        // Only the first payment is made on the website; the app makes the others.
        const page = name === 'first payment' ? /\/razorpay\/callback$/ : /\/razorpay\/callback\/app$/;
        assert.match(callbacks.at(-1), page);
      },
    );

    await t.test(`${name}: cancelled while its link is made, so the link is cancelled too`, async () => {
      const { A, buy } = await setUp((nextAcademy += 2));
      const linksBefore = linkNo;
      whileMakingLink = (paymentId) =>
        query(`UPDATE payments SET status = 'failed', note = 'Cancelled by the Owner' WHERE id = $1`, [
          paymentId,
        ]);
      try {
        const res = await buy();
        assert.equal(res.status, 409, JSON.stringify(res.body));
        assert.equal(res.body.error.code, 'NOT_PENDING');
      } finally {
        whileMakingLink = null;
      }
      assert.equal(linkNo, linksBefore + 1);
      assert.ok(cancelled.includes(`plink_${stamp}_${linkNo}`), 'the link nobody kept is cancelled');
      const [payment] = await paymentsOf(A);
      assert.equal(payment.status, 'failed');
      assert.equal(payment.note, 'Cancelled by the Owner', 'the reason is not overwritten');
    });
  }

  await t.test('the app gets an order for its checkout, and paying it settles once', async () => {
    const { A } = await onBigPackage((nextAcademy += 2));
    const buy = (inApp) =>
      academyApi(A).post('/plan/renew', { months: 1, expectedAmountPaise: 118000, inApp });
    const { body } = await buy(true);
    assert.equal(body.url, null);
    assert.match(body.checkout.order_id, /^order_/);
    assert.equal(body.checkout.amount, 118000);
    assert.equal(body.checkout.key, 'rzp_test_x');
    assert.deepEqual((await buy(true)).body, body, 'pressing Pay twice gets the same order');
    assert.equal((await buy(false)).body.error.code, 'PENDING_EXISTS', 'an older app has no checkout');
    const link = await owner.post(`/payments/${body.paymentId}/razorpay-link`);
    assert.equal(link.body.error.code, 'PAID_IN_APP', 'never an order and a link for one payment');
    // The owner's list says so before anyone presses (D-70).
    const [row] = (await owner.get(`/academies/${A}/payments`)).body.payments;
    assert.equal(row.id, body.paymentId);
    assert.deepEqual([row.actions.link.ok, row.actions.link.reason], [false, link.body.error.message]);
    assert.deepEqual([row.actions.markPaid, row.actions.cancel], [{ ok: true }, { ok: true }]);

    const look = async () => (await academyApi(A).get(`/payments/${body.paymentId}`)).body.payment.state;
    assert.equal(await look(), 'waiting', 'a failed try is not a payment');
    paidOrders.set(body.checkout.order_id, 118000);
    assert.equal(await look(), 'paid', 'settled without a webhook');
    assert.equal((await orderWebhook(body.checkout.order_id, 118000)).body.result, 'already');
    const { rows } = await query(`SELECT count(*)::int AS n FROM subscriptions WHERE academy_id = $1`, [A]);
    assert.equal((await orderWebhook('order_of_a_link', 118000)).body.result, 'unknown');
    assert.equal(
      (await query(`SELECT count(*)::int AS n FROM subscriptions WHERE academy_id = $1`, [A])).rows[0].n,
      rows[0].n,
    );
  });

  for (const [name, setUp] of Object.entries(linkedPurchases)) {
    if (name === 'first payment') continue; // made by the owner, never in the app
    await t.test(`${name}: an order paid after the owner marked it paid by hand is flagged`, async () => {
      const { A, buy } = await setUp((nextAcademy += 2));
      const { body } = await buy({ inApp: true });
      assert.match(body.checkout.order_id, /^order_/);
      const byHand = { paidOn: '2026-01-05', paidBy: 'cash', note: 'Paid at the office' };
      const marked = await owner.post(`/payments/${body.paymentId}/mark-paid`, byHand);
      assert.equal(marked.status, 200, JSON.stringify(marked.body));
      const hook = await orderWebhook(body.checkout.order_id, body.amountPaise);
      assert.equal(hook.body.result, 'needs_look');
      assert.equal((await orderWebhook(body.checkout.order_id, body.amountPaise)).body.result, 'already');
      const [payment] = await paymentsOf(A);
      assert.equal(payment.method, 'manual');
      assert.match(payment.note, /^Needs a look: also paid on Razorpay.*Paid at the office$/);
    });
  }

  // Pressing Pay again follows the same rules for everything the app can buy.
  for (const [name, setUp] of Object.entries(linkedPurchases)) {
    if (name === 'first payment') continue;
    for (const inApp of [false, true]) {
      const way = inApp ? 'order' : 'link';
      await t.test(`${name}: Pay pressed twice at once gets one payment and one ${way}`, async () => {
        const { A, buy } = await setUp((nextAcademy += 2));
        const [first, second] = await Promise.all([buy({ inApp }), buy({ inApp })]);
        assert.ok(first.status < 300, JSON.stringify(first.body));
        assert.deepEqual(second.body, first.body);
        assert.deepEqual((await buy({ inApp })).body, first.body, 'and the same one later');
        assert.equal((await paymentsOf(A)).length, 1);
      });
    }

    await t.test(`${name}: Pay again, but Razorpay has the money already, so it is settled`, async () => {
      const { A, buy } = await setUp((nextAcademy += 2));
      const { body } = await buy({ inApp: true });
      paidOrders.set(body.checkout.order_id, body.amountPaise);
      const again = await buy({ inApp: true });
      assert.equal(again.status, 409, JSON.stringify(again.body));
      assert.equal(again.body.error.code, 'ALREADY_PAID');
      assert.deepEqual(
        (await paymentsOf(A)).map((p) => p.status),
        ['paid'],
      );
    });
  }

  await t.test('competition fee: other students on it get a new payment in its place', async () => {
    const A = await makeAcademy((nextAcademy += 2));
    const C = await openCompetition();
    const [one, two] = await register(academyApi(A), C, await makeStudents(A, 2));
    const pay = (registrationIds) => academyApi(A).post(`/competitions/${C}/pay`, { registrationIds });
    const both = await pay([one, two]);
    const only = await pay([one]);
    assert.equal(only.status, 200, JSON.stringify(only.body));
    assert.notEqual(only.body.paymentId, both.body.paymentId);
    assert.deepEqual(
      (await paymentsOf(A)).map((p) => p.status),
      ['failed', 'pending'],
    );
    // One of these is on the waiting payment and one is on none.
    assert.notEqual((await pay([one, two])).body.paymentId, only.body.paymentId);
  });

  await t.test('an order paid already is not cancelled by the owner, but settled', async () => {
    const { A } = await onBigPackage((nextAcademy += 2));
    const body = { months: 1, expectedAmountPaise: 118000, inApp: true };
    const { checkout, paymentId } = (await academyApi(A).post('/plan/renew', body)).body;
    paidOrders.set(checkout.order_id, 118000);
    assert.equal((await owner.post(`/payments/${paymentId}/cancel`)).status, 409);
    assert.equal((await paymentRow(paymentId)).status, 'paid');
  });

  await t.test('an order paid after the owner cancelled it adds nothing and is flagged', async () => {
    const { A } = await onBigPackage((nextAcademy += 2));
    const body = { months: 1, expectedAmountPaise: 118000, inApp: true };
    const { checkout, paymentId } = (await academyApi(A).post('/plan/renew', body)).body;
    assert.equal((await owner.post(`/payments/${paymentId}/cancel`)).status, 200);
    assert.equal((await orderWebhook(checkout.order_id, 118000)).body.result, 'needs_look');
    assert.match((await paymentRow(paymentId)).note, /^Needs a look/);
  });

  await t.test('a link for a payment already waiting: if Razorpay is down, it keeps waiting', async () => {
    const { A, big } = await onBigPackage((nextAcademy += 2));
    const renew = await owner.post(`/academies/${A}/renew`, {
      packageId: big,
      months: 1,
      expectedAmountPaise: 118000,
    });
    assert.equal(renew.status, 201, JSON.stringify(renew.body));
    const [payment] = await paymentsOf(A);
    linksRefused = true;
    try {
      assert.equal((await owner.post(`/payments/${payment.id}/razorpay-link`)).status, 502);
    } finally {
      linksRefused = false;
    }
    assert.equal((await paymentRow(payment.id)).status, 'pending');
  });

  await t.test('payments purpose filter and Packages vs Add-ons revenue summary (#40)', async () => {
    const A = await makeAcademy(4);
    const B = await makeAcademy(5);
    const { rows: pkgRows } = await query(
      `INSERT INTO packages (name, price_per_month_paise, student_limit, credits_per_month, sort_order)
       VALUES ($1, 100000, 50, 500, 99) RETURNING id`,
      [`Pkg ${stamp}`],
    );
    const pkgId = pkgRows[0].id;
    const { rows: addonRows } = await query(
      `INSERT INTO addons (name, price_paise, extra_credits, is_offered)
       VALUES ($1, 50000, 100, true) RETURNING id`,
      [`Addon ${stamp}`],
    );
    const addonId = addonRows[0].id;

    // Seed paid package (renew, upgrade), paid addon, unpaid addon, old package, and competition fee
    await query(
      `INSERT INTO payments (academy_id, purpose, package_id, amount_paise, status, method, recorded_by_owner_id, paid_at)
       VALUES ($1, 'renew', $2, 118000, 'paid', 'manual', $4, now()),
              ($1, 'upgrade', $2, 59000, 'paid', 'manual', $4, now() - interval '2 days'),
              ($1, 'renew', $2, 99900, 'pending', 'manual', NULL, NULL),
              ($1, 'renew', $2, 77700, 'paid', 'manual', $4, now() - interval '45 days'),
              ($3, 'renew', $2, 236000, 'paid', 'manual', $4, now())`,
      [A, pkgId, B, OWNER],
    );
    await query(
      `INSERT INTO payments (academy_id, purpose, addon_id, amount_paise, status, method, recorded_by_owner_id, paid_at)
       VALUES ($1, 'addon', $2, 59000, 'paid', 'manual', $4, now()),
              ($1, 'addon', $2, 11800, 'pending', 'manual', NULL, NULL),
              ($3, 'addon', $2, 29500, 'paid', 'manual', $4, now())`,
      [A, addonId, B, OWNER],
    );
    const C = await openCompetition();
    await query(
      `INSERT INTO payments (academy_id, purpose, competition_id, amount_paise, status, method, recorded_by_owner_id, paid_at)
       VALUES ($1, 'competition_fee', $2, 23600, 'paid', 'manual', $3, now())`,
      [A, C, OWNER],
    );

    const pkgList = await owner.get(`/payments?academyId=${A}&purpose=packages`);
    assert.equal(pkgList.status, 200);
    assert.equal(pkgList.body.payments.length, 4);
    assert.ok(
      pkgList.body.payments.every((p) => ['new', 'renew', 'upgrade', 'downgrade'].includes(p.purpose)),
    );

    const addonList = await owner.get(`/payments?academyId=${A}&purpose=addons`);
    assert.equal(addonList.status, 200);
    assert.equal(addonList.body.payments.length, 2);
    assert.ok(addonList.body.payments.every((p) => p.purpose === 'addon'));

    const compList = await owner.get(`/payments?academyId=${A}&purpose=competition_fee`);
    assert.equal(compList.status, 200);
    assert.equal(compList.body.payments.length, 1);
    assert.equal(compList.body.payments[0].purpose, 'competition_fee');

    const allList = await owner.get(`/payments?academyId=${A}&purpose=all`);
    assert.equal(allList.status, 200);
    assert.equal(allList.body.payments.length, 7);

    // 30d scoped to Academy A: renew (118000) + upgrade (59000) = 177000; addon = 59000
    const rev30A = await owner.get(`/payments/revenue?range=30d&academyId=${A}`);
    assert.equal(rev30A.status, 200);
    assert.equal(rev30A.body.packagesPaise, 177000);
    assert.equal(rev30A.body.addonsPaise, 59000);

    // "Received in the last 30 days" beside the chart: the same academy, the same money.
    assert.equal(allList.body.receivedLast30DaysPaise, rev30A.body.totalPaise);
    const { packagesPaise, addonsPaise, competitionFeesPaise, totalPaise } = rev30A.body;
    assert.ok(competitionFeesPaise > 0, 'its competition fee');
    assert.equal(packagesPaise + addonsPaise + competitionFeesPaise, totalPaise);

    // 3m scoped to Academy A includes the 45-day-old renew (+77700 = 254700)
    const rev3mA = await owner.get(`/payments/revenue?range=3m&academyId=${A}`);
    assert.equal(rev3mA.status, 200);
    assert.equal(rev3mA.body.packagesPaise, 254700);
    assert.equal(rev3mA.body.addonsPaise, 59000);
  });
});
