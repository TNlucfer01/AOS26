// AOS26: bugs found by running the website, both apps and Razorpay together
// (24 Dec 2026). Each test is one of them. Skipped unless AOS26_DB_TEST=1.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { skip, testWorld } from './helpers/world.js';

let world;
let owner;
const links = { made: 0, paid: false }; // what the fake Razorpay did, and whether it has the money

before(async () => {
  if (skip) return;
  world = await testWorld('INT');
  owner = await world.owner();
  const { config } = await import('../config/env.js');
  const { razorpay } = await import('../services/razorpay.service.js');
  Object.assign(config.razorpay, { keyId: 'rzp_test_x', keySecret: 'secret' });
  razorpay.fetch = async (url, { method }) => {
    await new Promise((done) => setTimeout(done, 50)); // so a second press comes while the link is being made
    if (method === 'GET') {
      const payments = [{ payment_id: `pay_${Date.now()}`, status: 'captured' }];
      const status = links.paid ? 'paid' : 'created';
      return { ok: true, json: async () => ({ status, amount_paid: 11800, payments }) };
    }
    if (url.endsWith('/cancel')) return { ok: false, status: 400, json: async () => ({}) };
    links.made += 1;
    const id = `plink_INT${Date.now()}_${links.made}`;
    return { ok: true, json: async () => ({ id, short_url: `https://rzp.io/i/${id}` }) };
  };
});
after(() => world?.close());

const newStudent = (name) => ({
  name,
  fatherName: 'Murugan',
  motherName: 'Valli',
  parentPhone: '9876543210',
  whatsapp: '9876543210',
  email: 'family@test.local',
  level: 1,
});

test(
  'a name in Tamil or Hindi letters is refused, on the website and in the app (D-89)',
  { skip },
  async () => {
    const academyId = await world.academy();
    const inApp = await world.asAcademy(academyId).post('/students', newStudent('தமிழ்செல்வன்'));
    assert.equal(inApp.body.error.code, 'INVALID_NAME');
    const onSite = await world.asOwner(owner).post('/students', { ...newStudent('प्रिया शर्मा'), academyId });
    assert.equal(onSite.body.error.code, 'INVALID_NAME');
    const digits = await world.asAcademy(academyId).post('/students', newStudent('Priya123'));
    assert.equal(digits.body.error.code, 'INVALID_NAME');
  },
);

// Only a real Postgres runs these two at the same moment (in-memory PGlite takes turns).
test('two students added at once: the last place goes to one of them', { skip }, async () => {
  const academyId = await world.academy({ student_limit: 1 });
  const add = () => world.asAcademy(academyId).post('/students', newStudent('Anu'));
  const codes = (await Promise.all([add(), add(), add()])).map((r) => r.status).sort();
  assert.deepEqual(codes, [201, 409, 409]);
});

test('an assessment remembers the login that made it', { skip }, async () => {
  const academyId = await world.academy();
  await world.questions([2]);
  const made = await world.asAcademy(academyId).post('/assessments', {
    name: 'Weekly',
    timeLimitMinutes: 10,
    endsAt: new Date(Date.now() + 864e5).toISOString(),
    studentIds: [await world.student(academyId)],
    countsByLevel: { 2: { addSub: 1, multiply: 0, divide: 0 } },
  });
  assert.equal(made.status, 201, JSON.stringify(made.body));
  const { rows } = await world.query('SELECT created_by FROM assessments WHERE id = $1', [
    made.body.assessment.id,
  ]);
  assert.equal(rows[0].created_by, String(academyId));
});

test('results say when an assessment was closed early, not only its end time', { skip }, async () => {
  const academyId = await world.academy();
  const academy = world.asAcademy(academyId);
  await world.questions([2]);
  const made = await academy.post('/assessments', {
    name: 'Weekly',
    timeLimitMinutes: 10,
    endsAt: new Date(Date.now() + 864e5).toISOString(),
    studentIds: [await world.student(academyId)],
    countsByLevel: { 2: { addSub: 1, multiply: 0, divide: 0 } },
  });
  const path = `/assessments/${made.body.assessment.id}`;
  assert.equal((await academy.post(`${path}/send`)).status, 200);
  assert.equal((await academy.get(`${path}/results`)).body.assessment.closedAt, null);
  assert.equal((await academy.post(`${path}/close`)).status, 200);
  const { assessment } = (await academy.get(`${path}/results`)).body;
  assert.ok(assessment.closedAt < assessment.endsAt, JSON.stringify(assessment));
});

test('Payments, "By hand": only payments someone really paid by hand', { skip }, async () => {
  const academy_id = await world.academy();
  const row = { academy_id, purpose: 'addon', amount_paise: 100, method: 'manual' };
  await world.insert('payments', { ...row, status: 'pending' });
  await world.insert('payments', { ...row, status: 'failed' });
  const paid = await world.insert('payments', {
    ...row,
    status: 'paid',
    paid_at: new Date(),
    recorded_by_owner_id: owner,
  });
  const res = await world.asOwner(owner).get(`/payments?method=manual&academyId=${academy_id}`);
  assert.deepEqual(
    res.body.payments.map((p) => p.id),
    [Number(paid)],
  );
});

test('an id or text the database cannot hold is refused, not a server error', { skip }, async () => {
  const tooBig = await world.asOwner(owner).get('/students/99999999999999999999');
  assert.equal(tooBig.status, 404);
  const zeroByte = await world.asOwner(owner).get('/students?search=%00');
  assert.equal(zeroByte.status, 400);
  const unreadable = await world.asOwner(owner).get('/quote?purchase=first_plan&months=1&packageId=1e30');
  assert.equal(unreadable.status, 400);
});

/** A package of ₹10 a month for each student place, with 10 credits for each. */
async function pack(name, limit) {
  const { rows } = await world.query(
    `INSERT INTO packages (name, price_per_month_paise, student_limit, credits_per_month, sort_order)
     SELECT $1, $2, $3, $4, coalesce(max(sort_order), 0) + 1 FROM packages RETURNING id`,
    [`${name} ${Date.now()}`, limit * 1000, limit, limit * 10],
  );
  return rows[0].id;
}

/** An academy whose plan started now on this package. */
async function academyOn(packageId, pricePaise = 10_000) {
  const academyId = await world.academy();
  await world.insert('subscriptions', {
    academy_id: academyId,
    package_id: packageId,
    months: 1,
    price_per_month_paise: pricePaise,
    total_paise: pricePaise,
    starts_at: new Date(),
    ends_at: new Date(Date.now() + 30 * 864e5),
  });
  return academyId;
}

// It costs nothing, so no owner records it: the database used to refuse that.
test('the Academy app can move to a smaller package at once', { skip }, async () => {
  const [big, small] = [await pack('INT Big', 100), await pack('INT Small', 50)];
  const academyId = await academyOn(big, 100_000);
  const academy = world.asAcademy(academyId);
  const moved = await academy.post('/plan/change-package', {
    packageId: Number(small),
    expectedAmountPaise: 0,
  });
  assert.equal(moved.status, 201, JSON.stringify(moved.body));
  assert.equal(moved.body.applied, true);
  const { rows } = await world.query('SELECT student_limit FROM academies WHERE id = $1', [academyId]);
  assert.equal(rows[0].student_limit, 50);
  const { creditHistory } = (await academy.get('/plan')).body;
  assert.deepEqual(
    creditHistory.map((h) => h.reasonText),
    ['Package changed'],
  );

  // Real money marked paid by hand still needs the owner who did it.
  const byNobody = { academy_id: academyId, purpose: 'addon', amount_paise: 100, method: 'manual' };
  await assert.rejects(
    world.insert('payments', { ...byNobody, status: 'paid', paid_at: new Date() }),
    /payments_manual_paid_check/,
  );
});

test('the same Promote sent twice moves a student up one level', { skip }, async () => {
  const academyId = await world.academy();
  const academy = world.asAcademy(academyId);
  const anu = await world.student(academyId);
  const promote = () => academy.post('/promote', { studentIds: [anu], reason: 'Term 1' });
  const level = async () =>
    (await world.query('SELECT level FROM students WHERE id = $1', [anu])).rows[0].level;

  const twice = await Promise.all([promote(), promote()]);
  assert.deepEqual(twice.map((r) => r.status).sort(), [200, 409]);
  assert.equal(await level(), 3);
  const again = await promote();
  assert.equal(again.body.error.code, 'JUST_PROMOTED');
  assert.match(again.body.error.message, /^Anu Kumar was promoted a moment ago/);

  // Undo puts the level back, so Promote may be used again.
  const undo = { studentIds: [anu], toLevel: 2, reason: 'Undo' };
  assert.equal((await academy.post('/students/level', undo)).status, 200);
  assert.equal((await promote()).status, 200);
  assert.equal(await level(), 3);
});

test('Pay pressed three times at once: one payment, one link', { skip }, async () => {
  const academyId = await academyOn(await pack('INT Pay', 10));
  const addonId = await world.insert('addons', {
    name: `INT add-on ${Date.now()}`,
    price_paise: 10000,
    extra_credits: 100,
    is_offered: true,
  });
  const presses = {
    '/plan/addons': { addonId: Number(addonId), expectedAmountPaise: 11800 },
    '/plan/renew': { months: 1, expectedAmountPaise: 11800 },
  };
  for (const [path, body] of Object.entries(presses)) {
    const before = links.made;
    const press = () => world.asAcademy(academyId).post(path, body);
    const [first, ...rest] = await Promise.all([press(), press(), press()]);
    assert.equal(first.status, 201, JSON.stringify(first.body));
    for (const r of rest) assert.deepEqual(r.body, first.body, path);
    assert.equal(links.made - before, 1, path);
  }
});

test('a payment Razorpay already has the money for is marked paid, not cancelled', { skip }, async () => {
  const academyId = await academyOn(await pack('INT Paid', 10));
  const bought = await world
    .asAcademy(academyId)
    .post('/plan/renew', { months: 1, expectedAmountPaise: 11800 });
  const { paymentId } = bought.body;
  links.paid = true;
  try {
    const res = await world.asOwner(owner).post(`/payments/${paymentId}/cancel`);
    assert.equal(res.status, 409);
    assert.match(res.body.error.message, /marked as paid now/);
  } finally {
    links.paid = false;
  }
  const { rows } = await world.query('SELECT status FROM payments WHERE id = $1', [paymentId]);
  assert.equal(rows[0].status, 'paid');
});
