// AOS26: the demo data seeder (issues #20 to #22), checked through the real API
// on a REAL Postgres. It deletes every academy, student, payment and competition
// in that database, so it needs its own switch and must run on its own:
//
//   AOS26_DB_TEST=1 AOS26_DEMO_TEST=1 DATABASE_SSL=false \
//   DATABASE_URL="postgres://postgres@localhost:5433/aos26dev" \
//   node --test src/__tests__/db-seed-demo.test.js
//
// Never point it at Supabase: it wipes the live academies.

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';

const skip =
  (process.env.AOS26_DB_TEST !== '1' || process.env.AOS26_DEMO_TEST !== '1') &&
  'set AOS26_DB_TEST=1, AOS26_DEMO_TEST=1 and DATABASE_URL (a throwaway database) to run';

let app;
let query;
let getClient;
let pool;
let seedDemo;
let ownerAuth;

async function setup() {
  ({ query, getClient, pool } = await import('../config/db.js'));
  ({ seedDemo } = await import('../utils/seedDemo.js'));
  const { createApp } = await import('../app.js');
  const { signToken } = await import('../middlewares/auth.js');
  const { sessionLookups } = await import('../services/session.service.js');

  let owner = (await query(`SELECT id FROM owners ORDER BY created_at, id LIMIT 1`)).rows[0]?.id;
  if (!owner) {
    owner = (
      await query(
        `INSERT INTO owners (name, email, password_hash) VALUES ('Demo owner', 'demo-owner@example.com', 'x') RETURNING id`,
      )
    ).rows[0].id;
  }
  sessionLookups.owner = async (id) => (id === owner ? new Date('2026-01-01T00:00:00Z') : undefined);
  const token = signToken({ sub: owner, role: 'owner' });
  ownerAuth = (req) => req.set('Authorization', `Bearer ${token}`);
  app = createApp();
}

async function seed(options) {
  const client = await getClient();
  try {
    return await seedDemo(client, options);
  } finally {
    client.release();
  }
}

const get = (path) => ownerAuth(request(app).get(`/api/owner${path}`));
const one = async (sql, params) => (await query(sql, params)).rows[0];
const academyId = async (name) => Number((await one(`SELECT id FROM academies WHERE name = $1`, [name])).id);

after(async () => {
  if (pool) await pool.end();
});

test('demo seeder', { skip }, async (t) => {
  await setup();

  // Clutter the seeder should clear: a test academy, a retired Basic, an extra package.
  await seed({ reset: true });
  await query(
    `INSERT INTO academies (name, owner_name, phone, email, status) VALUES ('Test academy', 'T', '9999999990', 'clutter@test.local', 'active')`,
  );
  await query(`UPDATE packages SET retired_at = now() WHERE name = 'Basic'`);
  await query(`INSERT INTO packages (sort_order, name) VALUES (99, 'Gold test')`);
  const before = await one(
    `SELECT (SELECT count(*) FROM questions) AS questions, (SELECT count(*) FROM owners) AS owners,
            (SELECT count(*) FROM reminder_settings) AS settings`,
  );

  await t.test('refuses to run on a database with academies unless --reset', async () => {
    await assert.rejects(seed(), /--reset/);
  });

  await t.test('--reset clears clutter and keeps owners, questions and settings', async () => {
    await seed({ reset: true });
    const after = await one(
      `SELECT (SELECT count(*) FROM questions) AS questions, (SELECT count(*) FROM owners) AS owners,
              (SELECT count(*) FROM reminder_settings) AS settings`,
    );
    assert.deepEqual(after, before);
    assert.equal(Number((await one(`SELECT count(*) AS n FROM academies WHERE name = 'Test academy'`)).n), 0);
    const pkgs = (
      await query(`SELECT name, retired_at, price_per_month_paise FROM packages ORDER BY sort_order`)
    ).rows;
    assert.deepEqual(
      pkgs.map((p) => p.name),
      ['Basic', 'Standard', 'Pro'],
    );
    assert.ok(pkgs.every((p) => p.retired_at === null));
    assert.equal(Number((await one(`SELECT min(roll_no) AS r FROM students`)).r.slice(2)), 10001);
  });

  await t.test('Packages page: 3 packages, 2 add-ons on offer and 1 hidden, add-on in use', async () => {
    const r = await get('/packages');
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.packages.length, 3);
    assert.equal(r.body.addons.length, 3);
    assert.equal(r.body.addons.filter((a) => a.isOffered === false).length, 1);
    const offered = r.body.addons.filter((a) => a.isOffered !== false);
    assert.ok(
      offered.every((a) => Number(a.academiesUsing) > 0),
      JSON.stringify(offered),
    );
  });

  await t.test('Dashboard: Vedic Minds Academy tops the renewals due', async () => {
    const r = await get('/dashboard');
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.renewalsDue[0].academyName, 'Vedic Minds Academy');
    assert.ok(r.body.renewalsDue.some((d) => d.academyName === 'Bright Beads Centre' && d.renewalWaiting));
    assert.ok(r.body.waitingFirstPayment >= 1);
    assert.ok(
      r.body.renewalsDue.every((d) => typeof d.standing === 'string' && typeof d.standingWords === 'string'),
    );
  });

  await t.test('Academies list: every status filter has an academy', async () => {
    const expected = {
      active: 'Kids Math',
      expiring: 'Bright Beads Centre',
      expired: 'Vedic Minds Academy',
      pending_payment: 'Sunrise Abacus',
      paused: 'Genius Abacus Studio',
    };
    for (const [status, name] of Object.entries(expected)) {
      const r = await get(`/academies?status=${status}`);
      assert.equal(r.status, 200, JSON.stringify(r.body));
      assert.ok(
        r.body.academies.some((a) => a.name === name),
        `${status} should list ${name}: ${r.body.academies.map((a) => a.name)}`,
      );
    }
  });

  await t.test('Academy detail: Kids Math is full and its credit history adds up', async () => {
    const id = await academyId('Kids Math');
    const a = (await get(`/academies/${id}`)).body.academy;
    assert.equal(a.studentLimit, 50);
    const students = (await get(`/academies/${id}/students`)).body.students;
    assert.equal(students.filter((s) => s.status === 'active').length, 50);
    const limits = (await get(`/academies/${id}/limits`)).body;
    assert.ok(limits.changes.some((c) => c.field === 'student_limit'));
    assert.equal(limits.creditHistory[0].balanceAfter, a.creditsTotal - a.creditsUsed);
    for (const tab of ['assessments', 'payments', 'messages']) {
      assert.equal((await get(`/academies/${id}/${tab}`)).status, 200, tab);
    }
  });

  await t.test('Sri Abacus is at about 82% of its credits', async () => {
    const a = await one(`SELECT credits_total, credits_used FROM academies WHERE name = 'Sri Abacus'`);
    const pct = a.credits_used / a.credits_total;
    assert.ok(pct >= 0.8 && pct < 0.9, `credit use ${pct}`);
  });

  await t.test('every credit history ends at the credits left', async () => {
    const off = await one(
      `SELECT count(*) AS n FROM academies a
        WHERE a.status <> 'pending_payment'
          AND (SELECT balance_after FROM credit_history h WHERE h.academy_id = a.id
                ORDER BY created_at DESC, id DESC LIMIT 1) <> a.credits_total - a.credits_used`,
    );
    assert.equal(Number(off.n), 0);
    const single = await one(`SELECT count(*) AS n FROM assessments WHERE cardinality(levels) = 1`);
    assert.ok(Number(single.n) >= 1);
  });

  await t.test("Student portfolio: Asha's level 3 growth and promotion", async () => {
    const asha = await one(`SELECT id FROM students WHERE name = 'Asha Raman'`);
    const r = await get(`/students/${asha.id}`);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.student.level, 3);
    assert.ok(r.body.results.length >= 5);
    assert.ok(r.body.messages.length >= 1, 'Asha should have messages');
    const scores = r.body.results.map((x) => x.score);
    assert.ok(scores.at(-1) > scores[0], `scores should rise: ${scores}`);
    const waiting = await get('/students?status=waiting_approval');
    assert.equal(waiting.status, 200);
    assert.ok(waiting.body.students.length >= 3);
  });

  await t.test('Payments: GST adds up, all methods shown, revenue answers', async () => {
    const bad = await one(
      `SELECT count(*) AS n FROM payments WHERE base_amount_paise + gst_paise <> amount_paise`,
    );
    assert.equal(Number(bad.n), 0);
    const kinds = (await query(`SELECT DISTINCT status FROM payments`)).rows.map((r) => r.status).sort();
    assert.deepEqual(kinds, ['failed', 'paid', 'pending']);
    const paidBy = (await query(`SELECT DISTINCT paid_by FROM payments WHERE paid_by IS NOT NULL`)).rows
      .length;
    assert.ok(paidBy >= 4);
    assert.equal((await get('/payments')).status, 200);
    assert.equal((await get('/payments/revenue')).status, 200);
    const pending = await one(
      `SELECT count(*) AS n FROM payments WHERE status = 'pending' AND purpose IN ('renew', 'upgrade', 'downgrade')
        GROUP BY academy_id ORDER BY n DESC LIMIT 1`,
    );
    assert.equal(Number(pending.n), 1);
  });

  await t.test('Competitions: the clock leaves them alone, Winter Cup filters work', async () => {
    const list = (await get('/competitions')).body.competitions;
    const status = Object.fromEntries(list.map((c) => [c.name, c.status]));
    assert.deepEqual(status, {
      'Autumn Abacus Cup': 'results_released',
      'Winter Cup': 'marked',
      'Spring Championship': 'registration_open',
      'Summer Junior Open': 'draft',
    });
    const winter = list.find((c) => c.name === 'Winter Cup');
    const r = await get(`/competitions/${winter.id}/results?level=2&minMarks=25`);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.ok(r.body.results.length >= 6);
    const regs = (await get(`/competitions/${winter.id}/registrations`)).body.registrations;
    assert.equal(regs.length, 35);
    const paper = await get(`/competitions/${winter.id}/registrations/${regs[0].id}/paper`);
    assert.equal(paper.status, 200, JSON.stringify(paper.body));
    const certs = await one(
      `SELECT count(*) AS n FROM certificates ce JOIN competition_attempts ca ON ca.id = ce.competition_attempt_id
         JOIN registrations r ON r.id = ca.registration_id JOIN competitions c ON c.id = r.competition_id
        WHERE c.name = 'Autumn Abacus Cup'`,
    );
    assert.ok(Number(certs.n) >= 15);
  });

  await t.test("Payments: Bright Beads' waiting renewal can be marked paid by hand", async () => {
    // Its demo Razorpay link is made up, so marking it paid must not need
    // Razorpay (not set up here, as on the live server before keys).
    const { config } = await import('../config/env.js');
    const keys = { ...config.razorpay };
    config.razorpay.keyId = '';
    config.razorpay.keySecret = '';
    try {
      const waiting = await one(
        `SELECT p.id, p.razorpay_link_id FROM payments p JOIN academies a ON a.id = p.academy_id
          WHERE a.name = 'Bright Beads Centre' AND p.status = 'pending'`,
      );
      assert.match(waiting.razorpay_link_id, /^plink_DEMO/);
      const res = await ownerAuth(request(app).post(`/api/owner/payments/${waiting.id}/mark-paid`)).send({
        paidOn: new Date().toISOString().slice(0, 10),
        paidBy: 'upi',
        reference: 'UPI-TEST',
      });
      assert.equal(res.status, 200, JSON.stringify(res.body));
      assert.equal(res.body.payment.status, 'paid');
      const after = await one(`SELECT razorpay_link_id FROM payments WHERE id = $1`, [waiting.id]);
      assert.equal(after.razorpay_link_id, null);
    } finally {
      Object.assign(config.razorpay, keys);
    }
  });

  await t.test('after changes, --reset brings the same demo back', async () => {
    const id = await academyId('Kids Math');
    const raise = await ownerAuth(request(app).post(`/api/owner/academies/${id}/limits`)).send({
      studentLimit: 60,
      reason: 'Usability test',
    });
    assert.equal(raise.status, 200, JSON.stringify(raise.body));
    await query(`UPDATE academies SET login_paused_at = now(), login_paused_reason = 'x' WHERE id = $1`, [
      id,
    ]);
    await query(`DELETE FROM notification_logs`);
    const made = await seed({ reset: true });
    assert.equal(made.academies, 7);
    const kids = await one(`SELECT login_paused_at, student_limit FROM academies WHERE name = 'Kids Math'`);
    assert.equal(kids.login_paused_at, null);
    assert.equal(kids.student_limit, 50);
    assert.ok(Number((await one(`SELECT count(*) AS n FROM notification_logs`)).n) > 0);
  });
});
