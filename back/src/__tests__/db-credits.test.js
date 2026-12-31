// AOS26: Assessment Credits while an assessment is running (D-84, D-85), on a
// REAL Postgres: a renewal, the owner's Limit override with its undo, and the
// close, each with credits held. Skipped unless AOS26_DB_TEST=1 (npm run
// test:db uses in-memory PGlite).

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

const skip = process.env.AOS26_DB_TEST !== '1' && 'set AOS26_DB_TEST=1 and DATABASE_URL to run';
const stamp = (Date.now() % 1_000_000) + 463;

let query;
let pool;
let inTransaction;
let ownerId;
let packageId;
let academies = 0;
const one = async (sql, params) => (await query(sql, params)).rows[0];

before(async () => {
  if (skip) return;
  ({ query, pool, inTransaction } = await import('../config/db.js'));
  ownerId = (
    await one(`INSERT INTO owners (name, email, password_hash) VALUES ('O', $1, 'x') RETURNING id`, [
      `credits-owner${stamp}@test.local`,
    ])
  ).id;
  packageId = (
    await one(
      `INSERT INTO packages (name, price_per_month_paise, student_limit, credits_per_month, sort_order)
       VALUES ($1, 10000, 100, 500, (SELECT coalesce(max(sort_order), 0) + 1 FROM packages)) RETURNING id`,
      [`Credits ${stamp}`],
    )
  ).id;
});
after(async () => pool?.end());

/**
 * An academy with 200 credits, 50 used, and one running assessment that holds
 * 10: one for each of its students, of whom 6 have started.
 */
async function academyWithHeldCredits() {
  academies += 1;
  const academyId = Number(
    (
      await one(
        `INSERT INTO academies (name, owner_name, phone, email, status, plan_ends_at, student_limit,
                                credits_total, credits_used)
         VALUES ('Credits Academy', 'Ravi', $1, $2, 'active', now() + interval '10 days', 100, 200, 50)
         RETURNING id`,
        [`4${String(stamp * 10 + academies).padStart(9, '3')}`, `credits${stamp}-${academies}@test.local`],
      )
    ).id,
  );
  const assessmentId = Number(
    (
      await one(
        `INSERT INTO assessments (academy_id, public_code, name, levels, question_counts, time_limit_minutes, status, sent_at,
                                  ends_at, credits_held)
         VALUES ($1, $2, 'Weekly test', '{1}', '{}', 10, 'sent', now(), now() + interval '1 day', 10) RETURNING id`,
        [academyId, `CR${stamp}${academies}`],
      )
    ).id,
  );
  await query(
    `WITH kids AS (
       INSERT INTO students (academy_id, name, level, roll_no, status)
       SELECT $1, 'Kid ' || n, 1, $3 || n, 'active' FROM generate_series(1, 10) n
       RETURNING id)
     INSERT INTO attempts (assessment_id, student_id, academy_id, level, status, started_at)
     SELECT $2, id, $1, 1, CASE WHEN n <= 6 THEN 'started' ELSE 'assigned' END,
            CASE WHEN n <= 6 THEN now() END
       FROM (SELECT id, row_number() OVER (ORDER BY id) AS n FROM kids) k`,
    [academyId, assessmentId, `CR${stamp}-${academies}-`],
  );
  return { academyId, assessmentId };
}

async function left(academyId) {
  const { academyHomeStore } = await import('../models/academyHome.model.js');
  const { homeSummary } = await import('../services/academy.home.js');
  return homeSummary(await academyHomeStore.summaryRow(academyId));
}

/** The credit history, oldest first: [reason, change, balance after]. */
async function history(academyId) {
  const { rows } = await query(
    `SELECT reason, change, balance_after FROM credit_history WHERE academy_id = $1 ORDER BY id`,
    [academyId],
  );
  return rows.map((h) => [h.reason, h.change, h.balance_after]);
}

test(
  'a renewal: the warning and the history agree, and the new plan has all its credits',
  { skip },
  async () => {
    const { renewPlan } = await import('../models/academyPlan.model.js');
    const { creditsEndWarning } = await import('../controllers/academyPlan.controller.js');
    const { academyAssessmentStore } = await import('../models/academyAssessment.model.js');
    const { academyId, assessmentId } = await academyWithHeldCredits();
    assert.equal(
      creditsEndWarning(await left(academyId)),
      'Your 140 credits left will end when the new plan starts.',
    );

    const { id: paymentId } = await one(
      `INSERT INTO payments (academy_id, purpose, package_id, months, amount_paise, status, method,
                           recorded_by_owner_id, paid_at)
     VALUES ($1, 'renew', $2, 1, 11800, 'paid', 'manual', $3, now()) RETURNING id`,
      [academyId, packageId, ownerId],
    );
    await inTransaction((client) =>
      renewPlan(client, {
        id: paymentId,
        academy_id: academyId,
        package_id: packageId,
        months: 1,
        amount_paise: 11800,
        sold_students: 100,
        sold_credits: 500,
        sold_price_per_month_paise: 10000,
      }),
    );

    const afterRenewal = [
      ['assessment', -10, 140], // held by the running test: charged to the old plan
      ['plan_ended', -140, 0], // what the app warned about
      ['plan_grant', 500, 500],
    ];
    assert.deepEqual(await history(academyId), afterRenewal);
    assert.equal((await left(academyId)).creditsLeft, 500);

    // The test closes under the new plan: nothing is charged twice, nothing comes back.
    const { creditsReturned } = await academyAssessmentStore.close(academyId, assessmentId);
    assert.equal(creditsReturned, 0);
    assert.deepEqual(await history(academyId), afterRenewal);
    assert.equal((await left(academyId)).creditsLeft, 500);
  },
);

test('a Limit override and its undo leave held credits alone', { skip }, async () => {
  const { planStore } = await import('../models/plan.model.js');
  const { academyId } = await academyWithHeldCredits();
  await planStore.changeLimits(academyId, { creditsLeft: 300, reason: 'Goodwill', ownerId });
  assert.equal((await left(academyId)).creditsLeft, 300);
  const { id } = await one(`SELECT id FROM limit_overrides WHERE academy_id = $1`, [academyId]);
  await planStore.undoOverride(academyId, id, ownerId);
  assert.equal((await left(academyId)).creditsLeft, 140);
  assert.deepEqual(
    (await history(academyId)).map(([reason, change]) => [reason, change]),
    [
      ['owner_change', 160],
      ['owner_change', -160],
    ],
  );
});

test('two quick clicks on Undo put a limit back once', { skip }, async () => {
  const { planStore } = await import('../models/plan.model.js');
  const { academyId } = await academyWithHeldCredits();
  await planStore.changeLimits(academyId, { creditsLeft: 300, reason: 'Goodwill', ownerId });
  const { id } = await one(`SELECT id FROM limit_overrides WHERE academy_id = $1`, [academyId]);
  const clicks = await Promise.allSettled([
    planStore.undoOverride(academyId, id, ownerId),
    planStore.undoOverride(academyId, id, ownerId),
  ]);
  assert.deepEqual(clicks.map((c) => c.reason?.code ?? 'undone').sort(), ['ALREADY_UNDONE', 'undone']);
  assert.equal((await left(academyId)).creditsLeft, 140);
  assert.equal((await history(academyId)).length, 2);
});

test('a close: 6 started and are charged, 4 come back', { skip }, async () => {
  const { academyAssessmentStore } = await import('../models/academyAssessment.model.js');
  const { academyId, assessmentId } = await academyWithHeldCredits();
  const { creditsReturned } = await academyAssessmentStore.close(academyId, assessmentId);
  assert.equal(creditsReturned, 4);
  assert.equal((await left(academyId)).creditsLeft, 144);
  assert.deepEqual(await history(academyId), [['assessment', -6, 144]]);
});
