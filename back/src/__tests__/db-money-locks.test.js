// AOS26: two things happening to one payment at the same moment wait for each
// other instead of blocking each other for good (review of 31 Dec 2026, card 2).
// Needs two real connections, so the in-memory database only checks the results.
// Skipped unless AOS26_DB_TEST=1.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { skip, testWorld } from './helpers/world.js';

const ROUNDS = 25;

let world;
let competitionStore;
let paymentStore;
let studentStore;
let openCompetitionFee;
let inTransaction;
let lockCompetition;
let academyId;
let compId;

before(async () => {
  if (skip) return;
  world = await testWorld('LOCK');
  ({ inTransaction } = await import('../config/db.js'));
  ({ competitionStore, lockCompetition } = await import('../models/competition.model.js'));
  ({ openCompetitionFee } = await import('../models/competitionPayment.model.js'));
  ({ paymentStore } = await import('../models/payment.model.js'));
  ({ studentStore } = await import('../models/student.model.js'));
  academyId = await world.academy();
  compId = Number(await world.competition(await world.owner(), { seats: 500 }));
});
after(() => world?.close());

/** A student entered in the Competition, with a link waiting to be paid for the fee. */
async function entryWithLink() {
  const studentId = await world.student(academyId);
  const {
    created: [reg],
  } = await competitionStore.registerStudents(compId, [{ studentId, slot: 10 }]);
  const { paymentId, amountPaise } = await inTransaction(async (client) =>
    openCompetitionFee(client, { academyId, comp: await lockCompetition(client, compId), regIds: [reg.id] }),
  );
  const linkId = `plink_${world.stamp}_${paymentId}`;
  await paymentStore.saveRazorpayLink(paymentId, { id: linkId, url: null });
  const pay = () =>
    paymentStore.recordRazorpayPaid({ linkId, razorpayPaymentId: `pay_${paymentId}`, amountPaise });
  return { studentId, regId: Number(reg.id), paymentId, pay };
}

/** Runs both at once, many times: money is never lost, and nothing fails in a way nobody expects. */
async function atOnce(other) {
  for (let i = 0; i < ROUNDS; i += 1) {
    const entry = await entryWithLink();
    const [paid, done] = await Promise.allSettled([entry.pay(), other(entry)]);
    assert.equal(paid.status, 'fulfilled', paid.reason?.message);
    if (done.status === 'rejected')
      assert.equal(done.reason.status, 409, `${done.reason.code}: ${done.reason.message}`);
    const { rows } = await world.query(`SELECT status FROM payments WHERE id = $1`, [entry.paymentId]);
    assert.equal(rows[0].status, 'paid');
  }
}

test('Razorpay says paid while the Academy withdraws the student', { skip }, () =>
  atOnce(({ regId }) => competitionStore.withdrawRegistration(compId, regId, academyId)),
);

test('Razorpay says paid while the student is made inactive', { skip }, async () => {
  const { canArchive } = await import('../services/student.lifecycle.js');
  await atOnce(({ studentId }) => studentStore.archive(studentId, canArchive));
});

test('a transaction stopped by a deadlock runs once more, and only when asked', { skip }, async () => {
  const stopped = Object.assign(new Error('deadlock detected'), { code: '40P01' });
  let tries = 0;
  const once = async () => {
    tries += 1;
    if (tries === 1) throw stopped;
    return tries;
  };
  assert.equal(await inTransaction(once, { again: true }), 2);
  tries = 0;
  await assert.rejects(inTransaction(once), stopped);
});
