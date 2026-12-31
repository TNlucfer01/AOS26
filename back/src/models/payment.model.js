// AOS26: the one door every payment goes through (glossary "Payment", D-61,
// ADR AOS26-0001). Plans, add-ons and competition fees all open, settle and
// cancel payments here, so the money rules live in one place:
//
// 1. A payment row is opened first: "pending", or straight away "paid" when
//    the owner marks it paid by hand.
// 2. What it bought is added by its purpose's settler, in the SAME
//    transaction that marks it paid, and only once (payments.applied_at).
//    A double click or a repeated Razorpay webhook can't add it twice.
// 3. If it is paid after what it bought no longer applies (an add-on after
//    the plan ended, a competition fee after registration closed), it is
//    kept as paid with a "Needs a look" note and adds nothing (decision Q4).
//
// This module knows nothing about plans or competitions. Each area tells
// it what to do when its kind of payment is paid, with onPaid().

import { inTransaction, query } from '../config/db.js';
import { AppError } from '../utils/httpError.js';
import { splitGstFromTotal } from '../utils/gst.js';
import { razorpay } from '../services/razorpay.service.js';

/** The note that marks a paid payment the owner should look at. */
export const NEEDS_LOOK = 'Needs a look';

/** Why the Owner must check this payment, or null: it was paid, but added nothing (or was paid twice). */
export const needsLookReason = ({ status, note }) =>
  status === 'paid' && note?.startsWith(NEEDS_LOOK) ? note.slice(NEEDS_LOOK.length).replace(/^: /, '') : null;

/** The same rule for lists and counts; `pm` is the payments table. */
export const needsLookSql = (pm = 'pm') => `(${pm}.status = 'paid' AND ${pm}.note LIKE '${NEEDS_LOOK}%')`;

/** The note on a waiting payment the owner cancelled (status 'failed'). */
export const CANCELLED_BY_OWNER = 'Cancelled by the Owner';

// purpose -> async (client, payment, given) => undefined | { needsLook: reason, afterCommit?: () => Promise }
const settlers = new Map();

/**
 * Tells the Payment module what a purpose buys. The settler runs inside the
 * paying transaction. It returns { needsLook: 'why' } when the payment no
 * longer applies, and may return afterCommit for work (like messages) that
 * must only happen once the payment is saved. `given` is what the caller who
 * marks it paid by hand already has for it, e.g. the login the owner will be
 * shown (a first plan); it is {} when Razorpay says it was paid.
 */
export function onPaid(purpose, settler) {
  settlers.set(purpose, settler);
}

/**
 * Runs the purpose's settler once for a paid payment. Returns
 * { result: 'paid' | 'needs_look', afterCommit: [] }.
 */
async function applyPayment(client, paymentId, given = {}) {
  const { rows } = await client.query(
    `UPDATE payments SET applied_at = now()
      WHERE id = $1 AND status = 'paid' AND applied_at IS NULL
      RETURNING *`,
    [paymentId],
  );
  const payment = rows[0];
  if (!payment) return { result: 'already', afterCommit: [] };
  const settler = settlers.get(payment.purpose);
  if (!settler) throw new Error(`No settler for payment purpose "${payment.purpose}"`);
  const done = (await settler(client, payment, given)) ?? {};
  if (done.needsLook) {
    await flagNeedsLook(client, payment.id, done.needsLook);
    return { result: 'needs_look', afterCommit: [] };
  }
  return { result: 'paid', afterCommit: done.afterCommit ? [done.afterCommit] : [] };
}

/**
 * Locks what a payment is for, before the payment itself: its Competition, or
 * else its Academy. Everything that cancels or settles a payment (registration
 * closing, a withdrawal, a plan change) takes its locks in this order, so two of
 * them never wait for each other.
 */
async function lockWhatItIsFor(client, { academy_id: academyId, competition_id: competitionId }) {
  if (competitionId)
    await client.query(`SELECT id FROM competitions WHERE id = $1 FOR UPDATE`, [competitionId]);
  else await client.query(`SELECT id FROM academies WHERE id = $1 FOR UPDATE`, [academyId]);
}

async function flagNeedsLook(client, paymentId, reason) {
  await client.query(`UPDATE payments SET note = $2 WHERE id = $1`, [paymentId, `${NEEDS_LOOK}: ${reason}`]);
}

function runAfterCommit(tasks) {
  for (const task of tasks) task().catch(() => {});
}

/**
 * Writes on a plan payment what it buys: the student places, the credits, and the
 * credits and price a month, as they are now. The settlers read only these, so an edit of
 * the Package or Add-on while the payment waits changes nothing for the academy
 * that bought it.
 */
export async function writeSoldTerms(client, paymentId) {
  await client.query(
    `UPDATE payments pm
        SET sold_students = p.student_limit,
            sold_credits = coalesce(pm.credits_delta, p.credits_per_month * pm.months),
            sold_credits_per_month = p.credits_per_month,
            sold_price_per_month_paise = p.price_per_month_paise
       FROM packages p
      WHERE pm.id = $1 AND p.id = pm.package_id`,
    [paymentId],
  );
  await client.query(
    `UPDATE payments pm SET sold_students = ad.extra_students, sold_credits = ad.extra_credits
       FROM addons ad
      WHERE pm.id = $1 AND ad.id = pm.addon_id`,
    [paymentId],
  );
}

/**
 * Opens a payment inside the caller's transaction and returns its id.
 * p = { academyId, purpose, amountPaise, baseAmountPaise?, gstPaise?,
 *       creditsDelta?, packageId?, months?, addonId?, competitionId?,
 *       registrationsCount?, paid?: { paidOn, paidBy, reference, note, proofImage, ownerId },
 *       given?, settle?: false }
 * A competition fee's total already includes GST, so it is split out here.
 * With `paid`, it is marked paid by hand and, unless settle is false,
 * settled at once (the caller then gets afterCommit tasks to run). `given`
 * goes to the settler, see onPaid().
 */
export async function openPayment(client, p) {
  let { baseAmountPaise = null, gstPaise = null } = p;
  if (baseAmountPaise === null && p.purpose === 'competition_fee') {
    ({ baseAmountPaise, gstPaise } = splitGstFromTotal(p.amountPaise));
  }
  const isPaid = Boolean(p.paid);
  const { rows } = await client
    .query(
      `INSERT INTO payments (academy_id, purpose, amount_paise, base_amount_paise, gst_paise,
                             credits_delta, status, method, package_id, months, addon_id,
                             competition_id, registrations_count, recorded_by_owner_id,
                             paid_by, reference, note, paid_at, proof_image)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 'manual', $8, $9, $10, $11, $12, $13, $14, $15, $16,
               CASE WHEN $7 = 'paid' THEN ($17::date)::timestamp AT TIME ZONE 'Asia/Kolkata' END, $18)
       RETURNING id`,
      [
        p.academyId,
        p.purpose,
        p.amountPaise,
        baseAmountPaise,
        gstPaise,
        p.creditsDelta ?? null,
        isPaid ? 'paid' : 'pending',
        p.packageId ?? null,
        p.months ?? null,
        p.addonId ?? null,
        p.competitionId ?? null,
        p.registrationsCount ?? null,
        isPaid ? p.paid.ownerId : null,
        p.paid?.paidBy ?? null,
        p.paid?.reference ?? null,
        p.paid?.note ?? null,
        p.paid?.paidOn ?? null,
        p.paid?.proofImage ?? null,
      ],
    )
    .catch((err) => {
      if (err.code === '23505' && err.constraint === 'payments_one_pending_plan') {
        throw new AppError(
          409,
          'PENDING_EXISTS',
          'This academy already has a renewal or package change waiting for payment. Mark that one paid first.',
        );
      }
      throw err;
    });
  const id = rows[0].id;
  if (p.packageId || p.addonId) await writeSoldTerms(client, id);
  if (isPaid && p.settle !== false) {
    const { afterCommit } = await applyPayment(client, id, p.given);
    return { id, afterCommit };
  }
  if (isPaid) await client.query(`UPDATE payments SET applied_at = now() WHERE id = $1`, [id]);
  return { id, afterCommit: [] };
}

/**
 * Marks a waiting payment paid by hand and settles it, inside the caller's
 * transaction. Returns the afterCommit tasks to run.
 * m = { paidOn, paidBy, reference, note, ownerId, proofImage?, and what the
 *       owner picked anew: amountPaise?, baseAmountPaise?, gstPaise?, packageId?, months? }
 */
export async function payByHand(client, paymentId, m, given) {
  const found = await client.query(`SELECT academy_id, competition_id FROM payments WHERE id = $1`, [
    paymentId,
  ]);
  if (found.rows[0]) await lockWhatItIsFor(client, found.rows[0]);
  const { rows } = await client.query(
    `UPDATE payments
        SET status = 'paid', method = 'manual', recorded_by_owner_id = $2, paid_by = $3,
            reference = $4, note = coalesce($5, note), amount_paise = coalesce($6, amount_paise),
            paid_at = ($7::date)::timestamp AT TIME ZONE 'Asia/Kolkata', proof_image = coalesce($8, proof_image),
            base_amount_paise = coalesce($9, base_amount_paise), gst_paise = coalesce($10, gst_paise),
            package_id = coalesce($11, package_id), months = coalesce($12, months)
      WHERE id = $1 AND status = 'pending'
      RETURNING id`,
    [
      paymentId,
      m.ownerId,
      m.paidBy,
      m.reference ?? null,
      m.note ?? null,
      m.amountPaise ?? null,
      m.paidOn,
      m.proofImage ?? null,
      m.baseAmountPaise ?? null,
      m.gstPaise ?? null,
      m.packageId ?? null,
      m.months ?? null,
    ],
  );
  if (!rows[0]) {
    throw new AppError(409, 'NOT_PENDING', 'This payment is no longer waiting. Refresh to see it.');
  }
  // The owner picked another package or number of months just now.
  if (m.packageId || m.months) await writeSoldTerms(client, paymentId);
  return (await applyPayment(client, paymentId, given)).afterCommit;
}

/**
 * The payment Razorpay says was paid, settled inside the caller's transaction:
 * { result, afterCommit }. See recordRazorpayPaid.
 */
async function settleRazorpayPaid(client, r) {
  const known = await client.query(
    `SELECT academy_id, competition_id FROM payments WHERE razorpay_link_id = $1`,
    [r.linkId],
  );
  if (!known.rows[0]) return { result: 'unknown', afterCommit: [] };
  await lockWhatItIsFor(client, known.rows[0]);
  // Read again with its lock: it may have been cancelled or paid while we waited.
  const found = await client.query(`SELECT * FROM payments WHERE razorpay_link_id = $1 FOR UPDATE`, [
    r.linkId,
  ]);
  const payment = found.rows[0];
  if (!payment) return { result: 'unknown', afterCommit: [] };
  if (payment.status === 'paid') {
    // An order can't be cancelled, so it can be paid after the owner marked it by hand.
    if (payment.method !== 'manual' || payment.note?.startsWith(NEEDS_LOOK)) {
      return { result: 'already', afterCommit: [] };
    }
    const before = payment.note ? ` Your note: ${payment.note}` : '';
    await flagNeedsLook(
      client,
      payment.id,
      `also paid on Razorpay (${r.razorpayPaymentId}) after you marked it paid, so it was paid twice. Refund one.${before}`,
    );
    return { result: 'needs_look', afterCommit: [] };
  }
  if (payment.status === 'failed' && payment.note?.startsWith(CANCELLED_BY_OWNER)) {
    await client.query(
      `UPDATE payments
          SET status = 'paid', method = 'razorpay', razorpay_payment_id = $2,
              razorpay_order_id = coalesce($3, razorpay_order_id), paid_at = now(),
              applied_at = now(), note = $4
        WHERE id = $1`,
      [
        payment.id,
        r.razorpayPaymentId,
        r.razorpayOrderId ?? null,
        `${NEEDS_LOOK}: paid on Razorpay after you cancelled it, so nothing was added. Check it in Razorpay.`,
      ],
    );
    return { result: 'needs_look', afterCommit: [] };
  }
  if (r.amountPaise !== payment.amount_paise) {
    // Should never happen (the link fixes the amount). Keep it waiting
    // for the owner to look at, rather than add the wrong thing.
    await client.query(`UPDATE payments SET note = $2 WHERE id = $1`, [
      payment.id,
      `Razorpay paid ${r.amountPaise} paise, expected ${payment.amount_paise}. Check in Razorpay.`,
    ]);
    return { result: 'mismatch', afterCommit: [] };
  }
  await client.query(
    `UPDATE payments
        SET status = 'paid', method = 'razorpay', razorpay_payment_id = $2,
            razorpay_order_id = coalesce($3, razorpay_order_id), paid_at = now()
      WHERE id = $1`,
    [payment.id, r.razorpayPaymentId, r.razorpayOrderId ?? null],
  );
  return applyPayment(client, payment.id);
}

/** The academy's first payment waiting with a payment link, if there is one. */
export async function findWaitingFirst(client, academyId) {
  const { rows } = await client.query(
    `SELECT * FROM payments WHERE academy_id = $1 AND purpose = 'new' AND status = 'pending'
      ORDER BY id DESC LIMIT 1`,
    [academyId],
  );
  return rows[0];
}

export const paymentStore = {
  /** The academy's first payment waiting with a payment link, if there is one. */
  waitingFirst: (academyId) => findWaitingFirst({ query }, academyId),

  /**
   * The academy's plan payment still waiting (renew or package change), with
   * its Razorpay link, or undefined. There is at most one (migration 007).
   */
  async waitingPlan(academyId) {
    const { rows } = await query(
      `SELECT id, purpose, package_id, months, amount_paise, razorpay_link_id, razorpay_link_url
         FROM payments
        WHERE academy_id = $1 AND status = 'pending' AND purpose IN ('renew', 'upgrade', 'downgrade')`,
      [academyId],
    );
    return rows[0];
  },

  /** An add-on payment of this academy still waiting, with its link, or undefined. */
  async waitingAddon(academyId, addonId) {
    const { rows } = await query(
      `SELECT id, addon_id, amount_paise, razorpay_link_id, razorpay_link_url
         FROM payments
        WHERE academy_id = $1 AND addon_id = $2 AND purpose = 'addon' AND status = 'pending'
        ORDER BY id DESC LIMIT 1`,
      [academyId, addonId],
    );
    return rows[0];
  },

  /**
   * One payment of this academy's, for the Academy app's Waiting for payment
   * screen (app #15, A-17). Another academy's payment is not found.
   */
  async findForAcademy(paymentId, academyId) {
    const { rows } = await query(
      `SELECT id, academy_id, purpose, amount_paise, status, applied_at, note, paid_at, competition_id,
              razorpay_link_id
         FROM payments WHERE id = $1 AND academy_id = $2`,
      [paymentId, academyId],
    );
    return rows[0];
  },

  /** Looks up one payment by its Razorpay payment link id (plink_...). */
  async findByRazorpayLinkId(linkId) {
    if (!linkId) return null;
    const { rows } = await query(`SELECT * FROM payments WHERE razorpay_link_id = $1`, [linkId]);
    return rows[0] ?? null;
  },

  /** Opens a payment in its own transaction. Returns the id. */
  async open(p) {
    const { id, afterCommit } = await inTransaction((client) => openPayment(client, p));
    runAfterCommit(afterCommit);
    return id;
  },

  /** Marks a waiting payment paid by hand and settles it (m: see payByHand). */
  async markPaid(paymentId, m) {
    runAfterCommit(await inTransaction((client) => payByHand(client, paymentId, m), { again: true }));
  },

  /**
   * A Razorpay payment link made for a waiting payment, or the order the
   * Academy app pays (order_..., with no url). Returns false when the
   * payment is no longer waiting, or already has a link (one link per payment).
   */
  async saveRazorpayLink(paymentId, link) {
    const { rowCount } = await query(
      `UPDATE payments SET method = 'razorpay', razorpay_link_id = $2, razorpay_link_url = $3
        WHERE id = $1 AND status = 'pending' AND razorpay_link_id IS NULL`,
      [paymentId, link.id, link.url],
    );
    return rowCount > 0;
  },

  /**
   * The owner cancelled a waiting payment (its Razorpay link is already
   * cancelled). It is kept as failed with the note CANCELLED_BY_OWNER and
   * keeps its link id, so a late Razorpay payment can still be found and
   * flagged. A Razorpay "link cancelled" webhook may have marked it failed
   * a moment before; that is overwritten. Returns false when it was paid.
   */
  async cancelByOwner(paymentId) {
    const { rowCount } = await query(
      `UPDATE payments SET status = 'failed', note = $2
        WHERE id = $1 AND status IN ('pending', 'failed')`,
      [paymentId, CANCELLED_BY_OWNER],
    );
    return rowCount > 0;
  },

  /** Razorpay couldn't make the link for a payment just opened: it fails at once. */
  async linkNotMade(paymentId) {
    await query(
      `UPDATE payments SET status = 'failed', note = 'The Razorpay link could not be made.'
        WHERE id = $1 AND status = 'pending'`,
      [paymentId],
    );
  },

  /** The link was cancelled (owner is marking it paid by hand instead). */
  async clearRazorpayLink(paymentId) {
    await query(
      `UPDATE payments SET method = 'manual', razorpay_link_id = NULL, razorpay_link_url = NULL
        WHERE id = $1 AND status = 'pending'`,
      [paymentId],
    );
  },

  /**
   * Razorpay says a payment link was paid (webhook). Marks it paid and
   * settles it once. Returns 'paid', 'needs_look', 'already', 'mismatch'
   * or 'unknown'. A payment marked failed after a failed try (or cancelled
   * with its plan) is still settled, since the money came in: its settler
   * flags it if what it bought no longer applies. One the owner cancelled
   * (CANCELLED_BY_OWNER) is kept as paid with a "Needs a look" note and adds
   * nothing, since the owner chose not to sell it.
   * r = { linkId, razorpayPaymentId, razorpayOrderId, amountPaise }
   */
  async recordRazorpayPaid(r) {
    const out = await inTransaction((client) => settleRazorpayPaid(client, r), { again: true });
    runAfterCommit(out.afterCommit);
    return out.result;
  },

  /** Razorpay says a link expired/cancelled or a payment failed (webhook). */
  async recordRazorpayFailed({ linkId, orderId, reason }) {
    if (!linkId && !orderId) return 'unknown';
    const { rowCount } = await query(
      `UPDATE payments
          SET status = 'failed', note = coalesce($3, note)
        WHERE status = 'pending'
          AND (($1::text IS NOT NULL AND razorpay_link_id = $1)
               OR ($2::text IS NOT NULL AND razorpay_order_id = $2))`,
      [linkId ?? null, orderId ?? null, reason ?? null],
    );
    return rowCount ? 'failed' : 'unknown';
  },
};

/**
 * Cancels waiting payments inside the caller's transaction (decision Q5).
 * Returns the Razorpay link ids to cancel once the transaction is saved.
 */
export async function cancelPendingPayments(client, paymentIds, reason) {
  if (!paymentIds.length) return [];
  const { rows } = await client.query(
    `UPDATE payments SET status = 'failed', note = $2
      WHERE id = ANY($1::bigint[]) AND status = 'pending'
      RETURNING razorpay_link_id`,
    [paymentIds, reason],
  );
  return rows.map((r) => r.razorpay_link_id).filter(Boolean);
}

/**
 * Cancels Razorpay links after their payments were cancelled. Best effort.
 * If Razorpay won't cancel a link because it was paid a moment ago, the
 * money is recorded on its payment (paid, "Needs a look" when what it
 * bought went to a newer payment), so a payment made on Razorpay is never
 * lost.
 */
export async function cancelRazorpayLinks(linkIds) {
  for (const id of linkIds) {
    try {
      await razorpay.cancelLink(id);
    } catch (err) {
      console.error(`Razorpay link ${id} not cancelled: ${err.message}`);
      await recordIfPaid(id);
    }
  }
}

async function recordIfPaid(linkId) {
  try {
    const link = await razorpay.fetchLink(linkId);
    if (link?.status !== 'paid') return;
    await paymentStore.recordRazorpayPaid({
      linkId,
      razorpayPaymentId: link.paymentId,
      razorpayOrderId: link.orderId,
      amountPaise: link.amountPaise,
    });
  } catch (err) {
    console.error(`Razorpay link ${linkId} not checked: ${err.message}`);
  }
}
