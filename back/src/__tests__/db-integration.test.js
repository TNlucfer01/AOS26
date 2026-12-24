// AOS26: bugs found by running the website, both apps and Razorpay together
// (24 Dec 2026). Each test is one of them. Skipped unless AOS26_DB_TEST=1.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { skip, testWorld } from './helpers/world.js';

let world;
let owner;

before(async () => {
  if (skip) return;
  world = await testWorld('INT');
  owner = await world.owner();
});
after(() => world?.close());

const newStudent = (name) => ({
  name,
  fatherName: 'முருகன்',
  motherName: 'வள்ளி',
  parentPhone: '9876543210',
  whatsapp: '9876543210',
  email: 'family@test.local',
  level: 1,
});

test('a name in Tamil or Hindi letters is accepted, on the website and in the app', { skip }, async () => {
  const academyId = await world.academy();
  const inApp = await world.asAcademy(academyId).post('/students', newStudent('தமிழ்செல்வன்'));
  assert.equal(inApp.status, 201, JSON.stringify(inApp.body));
  const onSite = await world.asOwner(owner).post('/students', { ...newStudent('प्रिया शर्मा'), academyId });
  assert.equal(onSite.status, 201, JSON.stringify(onSite.body));
  const digits = await world.asAcademy(academyId).post('/students', newStudent('Priya123'));
  assert.equal(digits.body.error.code, 'INVALID_NAME');
});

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

// It costs nothing, so no owner records it: the database used to refuse that.
test('the Academy app can move to a smaller package at once', { skip }, async () => {
  const pack = async (name, price, limit) => {
    const { rows } = await world.query(
      `INSERT INTO packages (name, price_per_month_paise, student_limit, credits_per_month, sort_order)
       SELECT $1, $2, $3, 1000, coalesce(max(sort_order), 0) + 1 FROM packages RETURNING id`,
      [`${name} ${Date.now()}`, price, limit],
    );
    return rows[0].id;
  };
  const [big, small] = [await pack('INT Big', 200000, 100), await pack('INT Small', 100000, 50)];
  const academyId = await world.academy();
  await world.insert('subscriptions', {
    academy_id: academyId,
    package_id: big,
    months: 1,
    price_per_month_paise: 200000,
    total_paise: 200000,
    starts_at: new Date(),
    ends_at: new Date(Date.now() + 30 * 864e5),
  });
  const academy = world.asAcademy(academyId);
  const moved = await academy.post('/plan/change-package', {
    packageId: Number(small),
    expectedAmountPaise: 0,
  });
  assert.equal(moved.status, 201, JSON.stringify(moved.body));
  assert.equal(moved.body.applied, true);
  const { rows } = await world.query('SELECT student_limit FROM academies WHERE id = $1', [academyId]);
  assert.equal(rows[0].student_limit, 50);

  // Real money marked paid by hand still needs the owner who did it.
  const byNobody = { academy_id: academyId, purpose: 'addon', amount_paise: 100, method: 'manual' };
  await assert.rejects(
    world.insert('payments', { ...byNobody, status: 'paid', paid_at: new Date() }),
    /payments_manual_paid_check/,
  );
});
