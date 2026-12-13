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
const stamp = Date.now() % 1_000_000;
let linkNo = 0;
const cancelled = [];

async function setup() {
  ({ query, pool } = await import('../config/db.js'));
  const { config } = await import('../config/env.js');
  const { razorpay } = await import('../services/razorpay.service.js');
  const { createApp } = await import('../app.js');
  ({ signToken } = await import('../middlewares/auth.js'));
  const { sessionLookups } = await import('../services/session.service.js');
  const owner = (
    await query(
      `INSERT INTO owners (name, email, password_hash) VALUES ('Pay owner', $1, 'x') RETURNING id`,
      [`payowner${stamp}@test.local`],
    )
  ).rows[0].id;
  sessionLookups.owner = async (id) => (id === owner ? new Date('2026-01-01T00:00:00Z') : undefined);
  const token = signToken({ sub: owner, role: 'owner' });
  ownerAuth = (req) => req.set('Authorization', `Bearer ${token}`);
  config.razorpay.keyId = 'rzp_test_x';
  config.razorpay.keySecret = 'secret';
  config.razorpay.webhookSecret = 'whsec';
  // A fake Razorpay: every new link gets its own id; cancels are noted.
  razorpay.fetch = async (url) => {
    if (url.endsWith('/cancel')) {
      cancelled.push(url.split('/').at(-2));
      return { ok: true, json: async () => ({}) };
    }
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
function academyApi(academyId) {
  const token = signToken({ sub: academyId, role: 'academy', academyId });
  const as = (req) => req.set('Authorization', `Bearer ${token}`);
  return {
    post: (path, body = {}) => as(request(app).post(`/api/academy${path}`).send(body)),
    del: (path) => as(request(app).delete(`/api/academy${path}`)),
  };
}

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

async function makeStudents(academyId, count) {
  const ids = [];
  for (let i = 0; i < count; i += 1) {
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

  await t.test('an add-on paid online after the plan ended is kept but adds nothing', async () => {
    const A = await makeAcademy(3);
    const addon = await owner.post('/addons', {
      name: `+100 ${stamp}`,
      pricePaise: 11800,
      extraCredits: 100,
    });
    assert.equal(addon.status, 201, JSON.stringify(addon.body));
    const buy = await owner.post(`/academies/${A}/addons`, { addonId: addon.body.addon.id });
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
});
