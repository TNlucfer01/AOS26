// AOS26: the last non-competition pieces of the 2-day plan, against a REAL
// Postgres (migrations up to 008): credit history filters, a limit change
// other than credits being undone, payment details with a receipt number,
// and the student portfolio (S-14) with what a delete would remove.
// Skipped unless AOS26_DB_TEST=1. Nothing is sent: email goes to the log.
//
//   AOS26_DB_TEST=1 DATABASE_URL="postgres://postgres@localhost:5433/aos26dev?sslmode=disable" \
//   DATABASE_SSL=false node --test src/__tests__/db-portfolio.test.js

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';

const skip = process.env.AOS26_DB_TEST !== '1' && 'set AOS26_DB_TEST=1 and DATABASE_URL to run';
const stamp = Date.now() % 1_000_000;
let app;
let query;
let pool;
let auth;
let OWNER;

async function setup() {
  ({ query, pool } = await import('../config/db.js'));
  const { config } = await import('../config/env.js');
  const { createApp } = await import('../app.js');
  const { signToken } = await import('../middlewares/auth.js');
  const { sessionLookups } = await import('../services/session.service.js');
  config.mailProvider = 'log';
  config.whatsapp.provider = 'none';
  const { rows } = await query(
    `INSERT INTO owners (name, email, password_hash) VALUES ('Portfolio owner', $1, 'x') RETURNING id`,
    [`portfolio-owner${stamp}@test.local`],
  );
  OWNER = rows[0].id;
  sessionLookups.owner = async (id) => (id === OWNER ? new Date('2026-01-01T00:00:00Z') : undefined);
  auth = (req) => req.set('Authorization', `Bearer ${signToken({ sub: OWNER, role: 'owner' })}`);
  app = createApp();
}

const get = (path) => auth(request(app).get(`/api/owner${path}`));
const post = (path, body = {}) => auth(request(app).post(`/api/owner${path}`).send(body));
const put = (path, body = {}) => auth(request(app).put(`/api/owner${path}`).send(body));
const del = (path) => auth(request(app).delete(`/api/owner${path}`));
const today = new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);

after(async () => pool?.end());

test('credit filters, payment details, student portfolio on a real database', { skip }, async (t) => {
  await setup();
  const pkg = await post('/packages', {
    name: `Portfolio ${stamp}`,
    pricePerMonthPaise: 100000,
    studentLimit: 5,
    creditsPerMonth: 500,
  });
  assert.equal(pkg.status, 201, JSON.stringify(pkg.body));
  const made = await post('/academies', {
    name: `Portfolio Academy ${stamp}`,
    ownerName: 'Meena',
    phone: `8${String(stamp).padStart(9, '2')}`,
    email: `portfolio${stamp}@test.local`,
    address: '12 Gandhi Road, Madurai',
    sendBy: [],
    plan: { packageId: pkg.body.package.id, months: 1, amountPaise: 100000, paidOn: today, paidBy: 'cash' },
  });
  assert.equal(made.status, 201, JSON.stringify(made.body));
  const A = made.body.academy.id;

  await t.test('credit history filters by reason and by date', async () => {
    const left = made.body.academy.creditsTotal - made.body.academy.creditsUsed;
    const ch = await post(`/academies/${A}/limits`, { creditsLeft: left + 50, reason: 'Goodwill' });
    assert.equal(ch.status, 200, JSON.stringify(ch.body));

    const all = (await get(`/academies/${A}/limits`)).body.creditHistory;
    assert.deepEqual(all.map((h) => h.reason).sort(), ['owner_change', 'plan_grant']);
    const grants = await get(`/academies/${A}/limits?reason=plan_grant`);
    assert.equal(grants.status, 200);
    assert.deepEqual(
      grants.body.creditHistory.map((h) => h.reason),
      ['plan_grant'],
    );
    const todays = await get(`/academies/${A}/limits?from=${today}&to=${today}`);
    assert.equal(todays.body.creditHistory.length, 2);
    const longAgo = await get(`/academies/${A}/limits?from=2020-01-01&to=2020-01-31`);
    assert.equal(longAgo.body.creditHistory.length, 0);
    // Bad filters are refused, not ignored.
    assert.equal((await get(`/academies/${A}/limits?reason=free_money`)).status, 400);
    assert.equal((await get(`/academies/${A}/limits?from=2026-13-01`)).status, 400);
    assert.equal((await get(`/academies/${A}/limits?from=2026-12-10&to=2026-12-01`)).status, 400);
  });

  await t.test('a student limit change shows in changes and can be undone', async () => {
    const ch = await post(`/academies/${A}/limits`, { studentLimit: 9, reason: 'Big batch' });
    assert.equal(ch.status, 200, JSON.stringify(ch.body));
    const limits = (await get(`/academies/${A}/limits`)).body;
    const change = limits.changes.find((c) => c.field === 'student_limit');
    assert.equal(change.canUndo, true);
    assert.equal(change.newValue, '9');
    const undo = await post(`/academies/${A}/limits/${change.id}/undo`);
    assert.equal(undo.status, 200, JSON.stringify(undo.body));
    assert.equal((await get(`/academies/${A}`)).body.academy.studentLimit, 5);
  });

  await t.test('payment details with a receipt number and what it gave', async () => {
    const list = (await get(`/academies/${A}/payments`)).body.payments;
    const first = list.find((p) => p.purpose === 'new');
    const d = await get(`/payments/${first.id}`);
    assert.equal(d.status, 200, JSON.stringify(d.body));
    assert.equal(d.body.payment.receiptNo, `MT-R-${String(first.id).padStart(6, '0')}`);
    assert.equal(d.body.payment.recordedBy, 'Portfolio owner');
    assert.equal(d.body.academy.address, '12 Gandhi Road, Madurai');
    assert.equal(d.body.plan.packageName, `Portfolio ${stamp}`);
    assert.equal(d.body.creditsAdded, 500);

    // A waiting payment has no receipt yet.
    const q = await get(`/quote?purchase=renew&academyId=${A}&packageId=${pkg.body.package.id}&months=1`);
    assert.equal(q.status, 200, JSON.stringify(q.body));
    const r = await post(`/academies/${A}/renew`, {
      packageId: pkg.body.package.id,
      months: 1,
      expectedAmountPaise: q.body.quote.amountPaise,
    });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    const w = await get(`/payments/${r.body.payment.id}`);
    assert.equal(w.body.payment.receiptNo, null);
    assert.equal(w.body.plan, null);
    assert.equal((await get('/payments/999999999')).status, 404);
  });

  await t.test('portfolio: results oldest first, level history, delete counts', async () => {
    const s = await post('/students', {
      academyId: A,
      name: 'Kavin',
      fatherName: 'Raj',
      motherName: 'Meena',
      parentPhone: '9876500002',
      whatsapp: '9876500002',
      email: 'kavin@test.local',
      level: 1,
      sendBy: [],
    });
    assert.equal(s.status, 201, JSON.stringify(s.body));
    const S = s.body.student.id;
    await put(`/students/${S}`, { ...s.body.student, level: 2, levelNote: 'Passed level 1' });

    // Two finished assessments and one still open (written straight to the
    // database, as the Academy and Student apps will later).
    const made = [];
    for (const [i, name] of ['November test', 'December test', 'Open test'].entries()) {
      const { rows } = await query(
        `INSERT INTO assessments (academy_id, public_code, name, levels, time_limit_minutes,
                                  question_counts, status, sent_at)
         VALUES ($1, $2, $3, '{1,2}', 10, '{"add_sub": 40, "multiply": 10}', 'sent', now() - $4::interval)
         RETURNING id`,
        [A, `P${stamp}${i}`, name, `${30 - i * 10} days`],
      );
      made.push(Number(rows[0].id));
    }
    await query(
      `INSERT INTO attempts (assessment_id, student_id, academy_id, status, started_at, submitted_at,
                             score, accuracy_percent, time_taken_seconds)
       VALUES ($1, $4, $5, 'submitted', now() - interval '20 days', now() - interval '20 days', 46, 92, 492),
              ($2, $4, $5, 'submitted', now() - interval '30 days', now() - interval '30 days', 40, 80, 580),
              ($3, $4, $5, 'assigned', NULL, NULL, NULL, NULL, NULL)`,
      [made[1], made[0], made[2], S, A],
    );

    const p = await get(`/students/${S}`);
    assert.equal(p.status, 200, JSON.stringify(p.body));
    assert.deepEqual(
      p.body.results.map((r) => r.name),
      ['November test', 'December test'],
    );
    assert.equal(p.body.results[1].score, 46);
    assert.equal(p.body.results[1].outOf, 50);
    assert.equal(p.body.results[1].accuracyPercent, 92);
    assert.equal(p.body.results[1].timeTakenSeconds, 492);
    assert.equal(p.body.levelHistory[0].note, 'Passed level 1');
    assert.deepEqual(p.body.willDelete, {
      results: 2,
      openAssessments: 1,
      competitionEntries: 0,
      levelChanges: 1,
    });

    assert.equal((await del(`/students/${S}`)).status, 409);
    const { rows } = await query(`SELECT count(*)::int AS n FROM attempts WHERE student_id = $1`, [S]);
    assert.equal(rows[0].n, 3);
  });
});
