// AOS26: payment links on a REAL Postgres (issue #74, ADR AOS26-0002).
// Through the API, with a fake Razorpay (razorpay.fetch) and a test email
// transport (useTransports, D-73), so nothing leaves this computer:
// the link is emailed when made and on "Send again", a first payment paid
// by link starts the plan and emails the login, "Cancel payment" cancels
// the link first, and a link paid after it was cancelled adds nothing.
// Skipped unless AOS26_DB_TEST=1.
//
//   AOS26_DB_TEST=1 DATABASE_URL="postgres://postgres@localhost:5433/aos26dev?sslmode=disable" \
//   DATABASE_SSL=false node --test src/__tests__/db-payment-links.test.js

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import request from 'supertest';

const skip = process.env.AOS26_DB_TEST !== '1' && 'set AOS26_DB_TEST=1 and DATABASE_URL to run';

let app;
let query;
let pool;
let ownerAuth;
let email;
let undoTransports;
let razorpayRefuses = false;
const stamp = Date.now() % 1_000_000;
let linkNo = 0;
let academyNo = 0;
const cancelled = [];

async function setup() {
  ({ query, pool } = await import('../config/db.js'));
  const { config } = await import('../config/env.js');
  const { razorpay } = await import('../services/razorpay.service.js');
  const { memoryTransport, useTransports } = await import('../services/transport.js');
  const { createApp } = await import('../app.js');
  const { signToken } = await import('../middlewares/auth.js');
  const { sessionLookups } = await import('../services/session.service.js');
  const owner = (
    await query(
      `INSERT INTO owners (name, email, password_hash) VALUES ('Link owner', $1, 'x') RETURNING id`,
      [`linkowner${stamp}@test.local`],
    )
  ).rows[0].id;
  sessionLookups.owner = async (id) => (id === owner ? new Date('2026-01-01T00:00:00Z') : undefined);
  const token = signToken({ sub: owner, role: 'owner' });
  ownerAuth = (req) => req.set('Authorization', `Bearer ${token}`);
  config.razorpay.keyId = 'rzp_test_x';
  config.razorpay.keySecret = 'secret';
  config.razorpay.webhookSecret = 'whsec';
  // A fake Razorpay: every new link gets its own id; cancels are noted.
  razorpay.fetch = async (url, opts = {}) => {
    if (opts.method === 'GET') {
      // How a link stands: still open (webhooks pay links in these tests).
      return { ok: true, json: async () => ({ id: url.split('/').at(-1), status: 'created', payments: [] }) };
    }
    if (url.endsWith('/cancel')) {
      if (razorpayRefuses) {
        return { ok: false, status: 400, json: async () => ({ error: { description: 'already paid' } }) };
      }
      cancelled.push(url.split('/').at(-2));
      return { ok: true, json: async () => ({}) };
    }
    linkNo += 1;
    return {
      ok: true,
      json: async () => ({ id: `plink_L${stamp}_${linkNo}`, short_url: `https://rzp.io/i/L${linkNo}` }),
    };
  };
  email = memoryTransport();
  undoTransports = useTransports({ email });
  app = createApp();
}

const owner = {
  get: (path) => ownerAuth(request(app).get(`/api/owner${path}`)),
  post: (path, body = {}) => ownerAuth(request(app).post(`/api/owner${path}`).send(body)),
};

/** Razorpay's "link paid" webhook, signed like the real one. */
function payWebhook(linkId, amountPaise) {
  const body = JSON.stringify({
    event: 'payment_link.paid',
    payload: {
      payment_link: { entity: { id: linkId, amount_paid: amountPaise } },
      payment: { entity: { id: `pay_${linkId}`, amount: amountPaise } },
    },
  });
  const sig = createHmac('sha256', 'whsec').update(body).digest('hex');
  return request(app)
    .post('/api/public/razorpay/webhook')
    .set('Content-Type', 'application/json')
    .set('X-Razorpay-Signature', sig)
    .send(body);
}

const paymentRow = async (id) => (await query(`SELECT * FROM payments WHERE id = $1`, [id])).rows[0];
const academyRow = async (id) => (await query(`SELECT * FROM academies WHERE id = $1`, [id])).rows[0];
const emailsTo = (to) => email.sent.filter((m) => m.to === to);

/** An academy still waiting for its first payment. */
async function newAcademy() {
  academyNo += 1;
  const n = academyNo;
  const mail = `link${stamp}${n}@test.local`;
  const id = Number(
    (
      await query(
        `INSERT INTO academies (name, owner_name, phone, email)
         VALUES ($1, 'Meena', $2, $3) RETURNING id`,
        [`Link Academy ${stamp}-${n}`, `6${String(stamp * 10 + n).padStart(9, '4')}`, mail],
      )
    ).rows[0].id,
  );
  return { id, mail };
}

/** An academy with a running plan and a renewal waiting for payment. */
async function academyWithWaitingRenewal(pkg) {
  const { id, mail } = await newAcademy();
  await query(
    `UPDATE academies SET status = 'active', plan_ends_at = now() + interval '20 days', student_limit = 50
      WHERE id = $1`,
    [id],
  );
  const renew = await owner.post(`/academies/${id}/renew`, {
    packageId: pkg,
    months: 1,
    expectedAmountPaise: 118000,
  });
  assert.equal(renew.status, 201, JSON.stringify(renew.body));
  const { rows } = await query(
    `SELECT id FROM payments WHERE academy_id = $1 AND purpose = 'renew' AND status = 'pending'`,
    [id],
  );
  return { id, mail, paymentId: Number(rows[0].id) };
}

after(async () => {
  undoTransports?.();
  await pool?.end();
});

test('payment links on a real database', { skip }, async (t) => {
  await setup();
  const pkg = Number(
    (
      await query(
        `INSERT INTO packages (name, price_per_month_paise, student_limit, credits_per_month, sort_order)
         VALUES ($1, 100000, 50, 500, 98) RETURNING id`,
        [`Link Pkg ${stamp}`],
      )
    ).rows[0].id,
  );

  await t.test('a link is emailed to the academy when made, and again on Send again', async () => {
    const { mail, paymentId } = await academyWithWaitingRenewal(pkg);
    const made = await owner.post(`/payments/${paymentId}/razorpay-link`);
    assert.equal(made.status, 200, JSON.stringify(made.body));
    assert.match(made.body.payment.razorpayLinkUrl, /^https:\/\/rzp\.io\/i\//);
    assert.deepEqual(made.body.email, {
      channel: 'email',
      to: mail,
      status: 'sent',
      error: null,
      words: `Email sent to ${mail}.`,
    });
    assert.equal(emailsTo(mail).length, 1);
    assert.ok(emailsTo(mail)[0].text.includes(made.body.payment.razorpayLinkUrl));
    assert.ok(emailsTo(mail)[0].text.includes('₹1,180'));

    // Asking again gives the same link and doesn't email it again.
    const same = await owner.post(`/payments/${paymentId}/razorpay-link`);
    assert.equal(same.body.payment.razorpayLinkUrl, made.body.payment.razorpayLinkUrl);
    assert.equal(same.body.email, null);
    assert.equal(emailsTo(mail).length, 1);

    const again = await owner.post(`/payments/${paymentId}/send-link`);
    assert.equal(again.status, 200);
    assert.equal(again.body.email.status, 'sent');
    assert.equal(emailsTo(mail).length, 2);

    const log = await query(
      `SELECT trigger, status FROM notification_logs WHERE recipient = $1 ORDER BY id`,
      [mail],
    );
    assert.deepEqual(
      log.rows.map((r) => [r.trigger, r.status]),
      [
        ['owner_message', 'sent'],
        ['owner_message', 'sent'],
      ],
    );
  });

  await t.test('Send again needs a link first', async () => {
    const { paymentId } = await academyWithWaitingRenewal(pkg);
    const res = await owner.post(`/payments/${paymentId}/send-link`);
    assert.equal(res.status, 409);
    assert.equal(res.body.error.code, 'NO_LINK');
  });

  await t.test('a first payment paid by link starts the plan and emails the login', async () => {
    const { id, mail } = await newAcademy();
    const res = await owner.post(`/academies/${id}/first-payment-link`, {
      packageId: pkg,
      months: 3,
      amountPaise: 354000,
    });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    assert.equal(res.body.payment.purpose, 'new');
    assert.equal(res.body.payment.status, 'pending');
    assert.equal(res.body.payment.amountPaise, 354000);
    assert.equal(res.body.email.status, 'sent');
    assert.equal((await academyRow(id)).status, 'pending_payment');

    // Only one waiting first payment at a time.
    const twice = await owner.post(`/academies/${id}/first-payment-link`, {
      packageId: pkg,
      months: 1,
      amountPaise: 118000,
    });
    assert.equal(twice.status, 409);
    assert.equal(twice.body.error.code, 'FIRST_PAYMENT_WAITING');

    const p = await paymentRow(res.body.payment.id);
    const hook = await payWebhook(p.razorpay_link_id, 354000);
    assert.equal(hook.body.result, 'paid');
    const a = await academyRow(id);
    assert.equal(a.status, 'active');
    assert.equal(a.student_limit, 50);
    assert.equal(a.credits_total, 1500);
    assert.equal(a.login_username, mail);
    assert.ok(a.password_hash);
    const sub = await query(`SELECT months, total_paise FROM subscriptions WHERE payment_id = $1`, [p.id]);
    assert.deepEqual(sub.rows[0], { months: 3, total_paise: 354000 });

    // The login email goes after the payment is saved.
    for (let i = 0; i < 50 && !emailsTo(mail).some((m) => m.subject === 'Your Abacus Online login'); i += 1) {
      await new Promise((r) => setTimeout(r, 20));
    }
    const login = emailsTo(mail).find((m) => m.subject === 'Your Abacus Online login');
    assert.ok(login, 'login emailed');
    assert.ok(login.text.includes(`Username: ${mail}`));

    // Razorpay sends the webhook again: settled once.
    assert.equal((await payWebhook(p.razorpay_link_id, 354000)).body.result, 'already');
    assert.equal((await academyRow(id)).credits_total, 1500);
  });

  await t.test(
    'marking the first payment paid by hand cancels its link and settles that payment',
    async () => {
      const { id } = await newAcademy();
      const res = await owner.post(`/academies/${id}/first-payment-link`, {
        packageId: pkg,
        months: 1,
        amountPaise: 118000,
      });
      const before = await paymentRow(res.body.payment.id);
      const byHand = await owner.post(`/academies/${id}/first-payment`, {
        packageId: pkg,
        months: 1,
        amountPaise: 100000,
        paidOn: '2026-12-16',
        paidBy: 'upi',
        reference: 'UPI-1',
      });
      assert.equal(byHand.status, 200, JSON.stringify(byHand.body));
      assert.ok(cancelled.includes(before.razorpay_link_id));
      const after = await paymentRow(before.id);
      assert.equal(after.status, 'paid');
      assert.equal(after.method, 'manual');
      assert.equal(after.amount_paise, 100000);
      assert.equal(after.razorpay_link_id, null);
      const firsts = await query(`SELECT count(*)::int AS n FROM payments WHERE academy_id = $1`, [id]);
      assert.equal(firsts.rows[0].n, 1);
      assert.equal((await academyRow(id)).status, 'active');
    },
  );

  await t.test('with only WhatsApp set up, the first login goes there, by hand or by link', async (t) => {
    const { memoryTransport, useTransports } = await import('../services/transport.js');
    const whatsapp = memoryTransport();
    useTransports({ email: memoryTransport({ ready: false }), whatsapp });
    t.after(() => (undoTransports = useTransports({ email, whatsapp: undefined })));
    // The website ticks the same boxes, instead of an email that can't arrive.
    const me = await ownerAuth(request(app).get('/api/owner/auth/me'));
    assert.deepEqual(me.body.owner.loginChannels, ['whatsapp'], JSON.stringify(me.body));

    const chosen = { packageId: pkg, months: 1, amountPaise: 118000 };
    const byHand = await newAcademy();
    const paid = await owner.post(`/academies/${byHand.id}/first-payment`, {
      ...chosen,
      paidOn: '2026-12-16',
      paidBy: 'cash',
    });
    assert.deepEqual(
      paid.body.login.sent.map((s) => [s.channel, s.status]),
      [['whatsapp', 'sent']],
      JSON.stringify(paid.body),
    );

    const byLink = await newAcademy();
    const { payment } = (await owner.post(`/academies/${byLink.id}/first-payment-link`, chosen)).body;
    await payWebhook((await paymentRow(payment.id)).razorpay_link_id, chosen.amountPaise);
    const gone = () => whatsapp.sent.find((m) => m.text.includes(`Username: ${byLink.mail}`));
    for (let i = 0; i < 50 && !gone(); i += 1) await new Promise((r) => setTimeout(r, 20));
    assert.ok(gone(), 'the login of the one who paid by link');
  });

  await t.test('a first payment starts the same plan however it is paid', async () => {
    const chosen = { packageId: pkg, months: 3, amountPaise: 354000 };
    const byHand = { ...chosen, paidOn: '2026-12-16', paidBy: 'upi', reference: 'UPI-2' };
    const link = (id) => owner.post(`/academies/${id}/first-payment-link`, chosen);
    const ways = {
      'by hand': (id) => owner.post(`/academies/${id}/first-payment`, byHand),
      'by hand, with a link waiting': async (id) => {
        await link(id);
        return owner.post(`/academies/${id}/first-payment`, byHand);
      },
      'by payment link': async (id) => {
        const { payment } = (await link(id)).body;
        return payWebhook((await paymentRow(payment.id)).razorpay_link_id, chosen.amountPaise);
      },
    };
    for (const [way, pay] of Object.entries(ways)) {
      const { id, mail } = await newAcademy();
      const paid = await pay(id);
      assert.equal(paid.status, 200, `${way}: ${JSON.stringify(paid.body)}`);

      const a = await academyRow(id);
      assert.deepEqual(
        [a.status, a.student_limit, a.credits_total, a.login_username, Boolean(a.password_hash)],
        ['active', 50, 1500, mail, true],
        way,
      );
      const { rows } = await query(
        `SELECT s.months, s.price_per_month_paise, s.total_paise, s.credits_granted,
                p.status, p.amount_paise, p.applied_at IS NOT NULL AS applied
           FROM subscriptions s JOIN payments p ON p.id = s.payment_id
          WHERE s.academy_id = $1`,
        [id],
      );
      assert.deepEqual(
        rows,
        [
          {
            months: 3,
            price_per_month_paise: 100000,
            total_paise: 354000,
            credits_granted: 1500,
            status: 'paid',
            amount_paise: 354000,
            applied: true,
          },
        ],
        way,
      );
    }
  });

  await t.test(
    'Cancel payment cancels the link; paid after that, it is flagged and adds nothing',
    async () => {
      const { id, paymentId } = await academyWithWaitingRenewal(pkg);
      await owner.post(`/payments/${paymentId}/razorpay-link`);
      const link = (await paymentRow(paymentId)).razorpay_link_id;
      const endsBefore = (await academyRow(id)).plan_ends_at;

      const res = await owner.post(`/payments/${paymentId}/cancel`);
      assert.equal(res.status, 200, JSON.stringify(res.body));
      assert.equal(res.body.payment.status, 'failed');
      assert.equal(res.body.payment.cancelled, true);
      assert.ok(cancelled.includes(link));

      const late = await payWebhook(link, 118000);
      assert.equal(late.body.result, 'needs_look');
      const p = await paymentRow(paymentId);
      assert.equal(p.status, 'paid');
      assert.match(p.note, /^Needs a look/);
      assert.ok(p.applied_at);
      assert.deepEqual((await academyRow(id)).plan_ends_at, endsBefore);
    },
  );

  await t.test('if Razorpay refuses to cancel the link, nothing changes', async () => {
    const { paymentId } = await academyWithWaitingRenewal(pkg);
    await owner.post(`/payments/${paymentId}/razorpay-link`);
    razorpayRefuses = true;
    try {
      const res = await owner.post(`/payments/${paymentId}/cancel`);
      assert.equal(res.status, 409);
      assert.equal(res.body.error.code, 'LINK_NOT_CANCELLED');
    } finally {
      razorpayRefuses = false;
    }
    assert.equal((await paymentRow(paymentId)).status, 'pending');
  });

  await t.test('only a waiting payment can be cancelled', async () => {
    const { paymentId } = await academyWithWaitingRenewal(pkg);
    assert.equal((await owner.post(`/payments/${paymentId}/cancel`)).status, 200);
    const again = await owner.post(`/payments/${paymentId}/cancel`);
    assert.equal(again.status, 409);
    assert.equal(again.body.error.code, 'NOT_PENDING');
  });
});
