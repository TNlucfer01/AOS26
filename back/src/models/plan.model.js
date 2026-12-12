// AOS26: plans and money after the first payment (M04/M06): renewals,
// changing package, add-ons, payments marked paid by hand or paid online
// through Razorpay, and the owner's own limit changes (with undo).
//
// The one rule that keeps the money safe: a payment row is created first
// (status "pending", or straight away "paid"). What it pays for is added to
// the academy by applyPayment(), in the SAME transaction that marks it
// paid, and only once (payments.applied_at). So a double click, a second
// browser tab or Razorpay sending the same webhook twice can't add a plan
// twice.

import { inTransaction, query } from '../config/db.js';
import { AppError } from '../utils/httpError.js';
import { gstFromBase } from '../utils/gst.js';
import { recordCreditChange } from './creditHistory.model.js';
import { sendCompetitionExamDetails } from '../services/competition.clock.js';

// India's date for a typed day, e.g. '2026-12-12' -> that day 00:00 IST.
const IST_DAY = `(($1::date)::timestamp AT TIME ZONE 'Asia/Kolkata')`;

/** Days (rounded up) left on the academy's plan; 0 when it has ended. */
async function daysLeft(client, academyId) {
  const { rows } = await client.query(
    `SELECT greatest(0, ceil(extract(epoch FROM (plan_ends_at - now())) / 86400))::int AS days
       FROM academies WHERE id = $1`,
    [academyId],
  );
  return rows[0]?.days ?? 0;
}

/** The package the academy is on now (its latest plan). */
async function currentPackage(client, academyId) {
  const { rows } = await client.query(
    `SELECT p.*, s.id AS subscription_id, s.months
       FROM subscriptions s JOIN packages p ON p.id = s.package_id
      WHERE s.academy_id = $1
      ORDER BY s.starts_at DESC, s.id DESC LIMIT 1`,
    [academyId],
  );
  return rows[0];
}

async function lockAcademy(client, academyId) {
  const { rows } = await client.query(`SELECT * FROM academies WHERE id = $1 FOR UPDATE`, [academyId]);
  if (!rows[0]) throw new AppError(404, 'NOT_FOUND', 'No such academy.');
  return rows[0];
}

async function findPackage(client, id) {
  return (await client.query(`SELECT * FROM packages WHERE id = $1`, [id])).rows[0];
}

/**
 * What a change of package costs and gives for the days left:
 * the price difference and the credit difference, per day of a 30-day month.
 * A smaller package costs nothing extra (no refunds in version 1).
 */
export function changeQuote({ fromPackage, toPackage, days }) {
  const priceDiff = (toPackage.price_per_month_paise - fromPackage.price_per_month_paise) * (days / 30);
  // Round base to whole rupees, never below zero; then add 18% GST.
  const baseAmountPaise = Math.max(0, Math.round(priceDiff / 100) * 100);
  const gstPaise = gstFromBase(baseAmountPaise);
  const amountPaise = baseAmountPaise + gstPaise;
  const credits = Math.round((toPackage.credits_per_month - fromPackage.credits_per_month) * (days / 30));
  return { baseAmountPaise, gstPaise, amountPaise, credits, days };
}

// ---- applying what a payment bought ------------------------------------

/**
 * Renewal: a new plan starts today. Days still left on the old plan are
 * added at the end, so renewing early loses no days. Credits left from the
 * old plan end with it (no rollover); the new plan's credits are added.
 */
async function applyRenewal(client, payment) {
  const academy = await lockAcademy(client, payment.academy_id);
  const pkg = await findPackage(client, payment.package_id);
  const days = await daysLeft(client, academy.id);
  const leftover = academy.credits_total - academy.credits_used;
  if (leftover > 0) {
    await client.query(`UPDATE academies SET credits_total = credits_used WHERE id = $1`, [academy.id]);
    await recordCreditChange(client, {
      academyId: academy.id,
      change: -leftover,
      reason: 'plan_ended',
      paymentId: payment.id,
      note: 'Credits left from the old plan end when it is renewed.',
    });
  }
  await client.query(
    `UPDATE subscriptions SET status = 'ended' WHERE academy_id = $1 AND status = 'active'`,
    [academy.id],
  );
  const credits = pkg.credits_per_month * payment.months;
  const updated = await client.query(
    `UPDATE academies
        SET status = 'active', student_limit = $2, credits_total = $3, credits_used = 0,
            plan_ends_at = now() + make_interval(months => $4, days => $5),
            next_package_id = NULL
      WHERE id = $1
      RETURNING plan_ends_at`,
    [academy.id, pkg.student_limit, credits, payment.months, days],
  );
  const sub = await client.query(
    `INSERT INTO subscriptions (academy_id, package_id, payment_id, months, price_per_month_paise,
                                total_paise, starts_at, ends_at, credits_granted)
     VALUES ($1, $2, $3, $4, $5, $6, now(), $7, $8) RETURNING id`,
    [
      academy.id,
      pkg.id,
      payment.id,
      payment.months,
      pkg.price_per_month_paise,
      payment.amount_paise,
      updated.rows[0].plan_ends_at,
      credits,
    ],
  );
  if (credits > 0) {
    await recordCreditChange(client, {
      academyId: academy.id,
      change: credits,
      reason: 'plan_grant',
      subscriptionId: sub.rows[0].id,
      paymentId: payment.id,
    });
  }
}

/** Change package straight away: new limits now, the end date stays. */
async function applyPackageChange(client, payment) {
  const academy = await lockAcademy(client, payment.academy_id);
  const from = await currentPackage(client, academy.id);
  const to = await findPackage(client, payment.package_id);
  const days = await daysLeft(client, academy.id);
  const creditsDelta =
    payment.credits_delta ?? changeQuote({ fromPackage: from, toPackage: to, days }).credits;
  // Never take away credits already used.
  const newTotal = Math.max(academy.credits_used, academy.credits_total + creditsDelta);
  const creditChange = newTotal - academy.credits_total;
  await client.query(
    `UPDATE academies SET student_limit = $2, credits_total = $3, next_package_id = NULL WHERE id = $1`,
    [academy.id, to.student_limit, newTotal],
  );
  await client.query(
    `UPDATE subscriptions SET status = 'ended' WHERE academy_id = $1 AND status = 'active'`,
    [academy.id],
  );
  const sub = await client.query(
    `INSERT INTO subscriptions (academy_id, package_id, payment_id, months, price_per_month_paise,
                                total_paise, starts_at, ends_at, credits_granted)
     SELECT $1, $2, $3, $4, $5, $6, now(), greatest(plan_ends_at, now() + interval '1 minute'), $7
       FROM academies WHERE id = $1
     RETURNING id`,
    [
      academy.id,
      to.id,
      payment.id,
      from.months,
      to.price_per_month_paise,
      payment.amount_paise,
      Math.max(0, creditChange),
    ],
  );
  if (creditChange !== 0) {
    await recordCreditChange(client, {
      academyId: academy.id,
      change: creditChange,
      reason: 'plan_grant',
      subscriptionId: sub.rows[0].id,
      paymentId: payment.id,
      note: `Changed from ${from.name} to ${to.name} with ${days} days left.`,
    });
  }
}

/** Add-on: extra students and/or credits until the plan ends. */
async function applyAddon(client, payment) {
  const academy = await lockAcademy(client, payment.academy_id);
  const addon = (await client.query(`SELECT * FROM addons WHERE id = $1`, [payment.addon_id])).rows[0];
  await client.query(
    `UPDATE academies SET student_limit = student_limit + $2, credits_total = credits_total + $3 WHERE id = $1`,
    [academy.id, addon.extra_students, addon.extra_credits],
  );
  const current = await currentPackage(client, academy.id);
  if (current) {
    await client.query(
      `INSERT INTO subscription_addons (subscription_id, addon_id, price_paise, quantity)
       VALUES ($1, $2, $3, 1)
       ON CONFLICT (subscription_id, addon_id) DO UPDATE
       SET quantity = subscription_addons.quantity + 1,
           price_paise = subscription_addons.price_paise + EXCLUDED.price_paise`,
      [current.subscription_id, addon.id, payment.amount_paise],
    );
  }
  if (addon.extra_credits > 0) {
    await recordCreditChange(client, {
      academyId: academy.id,
      change: addon.extra_credits,
      reason: 'top_up',
      paymentId: payment.id,
      note: addon.name,
    });
  }
}

/** Adds what a paid payment bought, once. Call inside the transaction that marks it paid. */
async function applyPayment(client, paymentId) {
  const { rows } = await client.query(
    `UPDATE payments SET applied_at = now()
      WHERE id = $1 AND status = 'paid' AND applied_at IS NULL
      RETURNING *`,
    [paymentId],
  );
  const payment = rows[0];
  if (!payment) return; // already added, or not paid
  if (payment.purpose === 'renew') await applyRenewal(client, payment);
  else if (payment.purpose === 'upgrade' || payment.purpose === 'downgrade')
    await applyPackageChange(client, payment);
  else if (payment.purpose === 'addon') await applyAddon(client, payment);
}

// ---- reading -------------------------------------------------------------

const PAYMENTS_SQL = `
  SELECT pm.*, a.name AS academy_name, p.name AS package_name, ad.name AS addon_name,
         c.name AS competition_name
    FROM payments pm
    JOIN academies a ON a.id = pm.academy_id
    LEFT JOIN packages p ON p.id = pm.package_id
    LEFT JOIN addons ad ON ad.id = pm.addon_id
    LEFT JOIN competitions c ON c.id = pm.competition_id`;

function likeParam(text) {
  return `%${text.replace(/[\\%_]/g, (ch) => `\\${ch}`)}%`;
}

export const planStore = {
  daysLeft: (academyId) => inTransaction((client) => daysLeft(client, academyId)),
  currentPackage: (academyId) => inTransaction((client) => currentPackage(client, academyId)),

  async findPayment(id) {
    return (await query(`${PAYMENTS_SQL} WHERE pm.id = $1`, [id])).rows[0];
  },

  /**
   * D-26 payment details and its receipt: the payment, who it is from
   * (the academy's contact details), who recorded it by hand, and what it
   * gave the academy (the plan it started, the credits it added).
   */
  async findPaymentDetail(id) {
    const payment = (
      await query(
        `SELECT pm.*, a.name AS academy_name, p.name AS package_name, ad.name AS addon_name,
                c.name AS competition_name,
                a.owner_name AS academy_owner_name, a.phone AS academy_phone,
                a.email AS academy_email, a.address AS academy_address,
                o.name AS recorded_by_name
           FROM payments pm
           JOIN academies a ON a.id = pm.academy_id
           LEFT JOIN packages p ON p.id = pm.package_id
           LEFT JOIN addons ad ON ad.id = pm.addon_id
           LEFT JOIN competitions c ON c.id = pm.competition_id
           LEFT JOIN owners o ON o.id = pm.recorded_by_owner_id
          WHERE pm.id = $1`,
        [id],
      )
    ).rows[0];
    if (!payment) return undefined;
    const [plan, credits] = await Promise.all([
      query(
        `SELECT s.starts_at, s.ends_at, s.months, p.name AS package_name
           FROM subscriptions s JOIN packages p ON p.id = s.package_id
          WHERE s.payment_id = $1
          ORDER BY s.starts_at DESC, s.id DESC LIMIT 1`,
        [id],
      ),
      // Credits it added: a top-up names the payment; a plan start names
      // the subscription the payment made.
      query(
        `SELECT coalesce(sum(h.change), 0)::int AS added
           FROM credit_history h
          WHERE h.change > 0
            AND (h.payment_id = $1
                 OR h.subscription_id IN (SELECT id FROM subscriptions WHERE payment_id = $1))`,
        [id],
      ),
    ]);
    return { payment, plan: plan.rows[0] ?? null, creditsAdded: credits.rows[0].added };
  },

  /**
   * Payments page and the academy's Payments tab.
   * f = { search, academyId, method, status, limit, offset }
   */
  async listPayments(f = {}) {
    const where = [];
    const params = [];
    const add = (sql, value) => {
      params.push(value);
      where.push(sql.replaceAll('?', `$${params.length}`));
    };
    if (f.search)
      add(
        `(a.name ILIKE ? OR pm.reference ILIKE ? OR pm.note ILIKE ? OR pm.razorpay_payment_id ILIKE ?
          OR pm.purpose ILIKE ? OR p.name ILIKE ? OR ad.name ILIKE ?)`,
        likeParam(f.search),
      );
    if (f.academyId) add('pm.academy_id = ?', f.academyId);
    if (f.method) add('pm.method = ?', f.method);
    if (f.status) add('pm.status = ?', f.status);
    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const total = await query(
      `SELECT count(*)::int AS n,
              coalesce(sum(pm.amount_paise) FILTER (WHERE pm.status = 'paid'), 0)::bigint AS paid
         FROM payments pm JOIN academies a ON a.id = pm.academy_id
         LEFT JOIN packages p ON p.id = pm.package_id LEFT JOIN addons ad ON ad.id = pm.addon_id
         ${whereSql}`,
      params,
    );
    const limit = f.limit ?? 1000;
    const rows = await query(
      `${PAYMENTS_SQL} ${whereSql}
        ORDER BY coalesce(pm.paid_at, pm.created_at) DESC, pm.id DESC
        LIMIT ${Number(limit)} OFFSET ${Number(f.offset ?? 0)}`,
      params,
    );
    return { rows: rows.rows, total: total.rows[0].n, paidPaise: Number(total.rows[0].paid) };
  },

  /** Money received (paid payments) in the last `days` days. */
  async moneyReceived(days) {
    const { rows } = await query(
      `SELECT coalesce(sum(amount_paise), 0)::bigint AS paise FROM payments
        WHERE status = 'paid' AND paid_at >= now() - make_interval(days => $1)`,
      [days],
    );
    return Number(rows[0].paise);
  },

  /**
   * Revenue chart on the Payments page: paid money per day or per month,
   * in India time, with empty days/months as 0 so the chart has no gaps.
   * r = { from: 'YYYY-MM-DD', to: 'YYYY-MM-DD', bucket: 'day' | 'month', academyId? }
   */
  async revenue(r) {
    const step = r.bucket === 'month' ? '1 month' : '1 day';
    const params = [r.from, r.to, r.bucket, step];
    let academySql = '';
    if (r.academyId) {
      params.push(r.academyId);
      academySql = `AND pm.academy_id = $${params.length}`;
    }
    const { rows } = await query(
      `WITH buckets AS (
         SELECT generate_series(date_trunc($3, $1::date), date_trunc($3, $2::date), $4::interval)::date AS start
       ),
       paid AS (
         SELECT date_trunc($3, (pm.paid_at AT TIME ZONE 'Asia/Kolkata'))::date AS start,
                sum(pm.amount_paise)::bigint AS paise, count(*)::int AS n
           FROM payments pm
          WHERE pm.status = 'paid'
            AND (pm.paid_at AT TIME ZONE 'Asia/Kolkata')::date BETWEEN $1::date AND $2::date
            ${academySql}
          GROUP BY 1
       )
       SELECT to_char(b.start, 'YYYY-MM-DD') AS start, coalesce(p.paise, 0)::bigint AS paise,
              coalesce(p.n, 0)::int AS n
         FROM buckets b LEFT JOIN paid p ON p.start = b.start
        ORDER BY b.start`,
      params,
    );
    return rows.map((row) => ({ start: row.start, paise: Number(row.paise), count: row.n }));
  },

  /** The owner's limit changes for an academy, newest first. */
  async listOverrides(academyId) {
    return (
      await query(`SELECT * FROM limit_overrides WHERE academy_id = $1 ORDER BY created_at DESC, id DESC`, [
        academyId,
      ])
    ).rows;
  },

  // ---- writing -----------------------------------------------------------

  /**
   * A new payment for a renewal, a change of package or an add-on.
   * p = { academyId, purpose, packageId?, months?, addonId?, amountPaise, ownerId,
   *       paid?: { paidOn, paidBy, reference, note } }
   * With `paid`, it is marked paid by hand and applied at once; without,
   * it waits (status pending) to be marked paid or paid through Razorpay.
   */
  async createPayment(p) {
    return inTransaction(async (client) => {
      await lockAcademy(client, p.academyId);
      const isPaid = Boolean(p.paid);
      const { rows } = await client
        .query(
          `INSERT INTO payments (academy_id, purpose, amount_paise, base_amount_paise, gst_paise,
                               credits_delta, status, method, package_id, months, addon_id, recorded_by_owner_id,
                               paid_by, reference, note, paid_at, proof_image)
         VALUES ($1, $2, $3, $4, $5, $6, $7, 'manual', $8, $9, $10, $11, $12, $13, $14,
                 CASE WHEN $7 = 'paid' THEN ($15::date)::timestamp AT TIME ZONE 'Asia/Kolkata' END, $16)
         RETURNING id`,
          [
            p.academyId,
            p.purpose,
            p.amountPaise,
            p.baseAmountPaise ?? null,
            p.gstPaise ?? null,
            p.creditsDelta ?? null,
            isPaid ? 'paid' : 'pending',
            p.packageId ?? null,
            p.months ?? null,
            p.addonId ?? null,
            isPaid ? p.ownerId : null,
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
      if (isPaid) await applyPayment(client, rows[0].id);
      return rows[0].id;
    });
  },

  /**
   * Marks a waiting payment as paid by hand and applies it.
   * m = { paidOn, paidBy, reference, note, ownerId, amountPaise? }
   */
  async markPaid(paymentId, m) {
    return inTransaction(async (client) => {
      const { rows } = await client.query(
        `UPDATE payments
            SET status = 'paid', method = 'manual', recorded_by_owner_id = $2, paid_by = $3,
                reference = $4, note = coalesce($5, note), amount_paise = coalesce($6, amount_paise),
                paid_at = ${IST_DAY.replace('$1', '$7')}, proof_image = coalesce($8, proof_image)
          WHERE id = $1 AND status = 'pending'
          RETURNING id`,
        [paymentId, m.ownerId, m.paidBy, m.reference, m.note ?? null, m.amountPaise ?? null, m.paidOn, m.proofImage ?? null],
      );
      if (!rows[0]) {
        throw new AppError(409, 'NOT_PENDING', 'This payment is no longer waiting. Refresh to see it.');
      }
      await applyPayment(client, paymentId);
    });
  },

  /** A Razorpay payment link made for a waiting payment. */
  async saveRazorpayLink(paymentId, link) {
    const { rowCount } = await query(
      `UPDATE payments SET method = 'razorpay', razorpay_link_id = $2, razorpay_link_url = $3
        WHERE id = $1 AND status = 'pending'`,
      [paymentId, link.id, link.url],
    );
    return rowCount > 0;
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
   * applies it once. Returns 'paid', 'already' or 'unknown'.
   * r = { linkId, razorpayPaymentId, razorpayOrderId, amountPaise }
   */
  async recordRazorpayPaid(r) {
    return inTransaction(async (client) => {
      const found = await client.query(`SELECT * FROM payments WHERE razorpay_link_id = $1 FOR UPDATE`, [
        r.linkId,
      ]);
      const payment = found.rows[0];
      if (!payment) return 'unknown';
      if (payment.status === 'paid') return 'already';
      if (r.amountPaise !== payment.amount_paise) {
        // Should never happen (the link fixes the amount). Keep it waiting
        // for the owner to look at, rather than add the wrong thing.
        await client.query(`UPDATE payments SET note = $2 WHERE id = $1`, [
          payment.id,
          `Razorpay paid ${r.amountPaise} paise, expected ${payment.amount_paise}. Check in Razorpay.`,
        ]);
        return 'mismatch';
      }
      if (payment.purpose === 'competition_fee') {
        const comp = (
          await client.query(`SELECT * FROM competitions WHERE id = $1 FOR UPDATE`, [payment.competition_id])
        ).rows[0];
        const regs = (
          await client.query(
            `SELECT r.*, s.name AS student_name, s.email AS student_email,
                    s.whatsapp AS student_whatsapp, s.parent_phone
               FROM registrations r
               JOIN students s ON s.id = r.student_id
              WHERE r.payment_id = $1`,
            [payment.id],
          )
        ).rows;
        if (!comp || comp.status !== 'registration_open' || !regs.length) {
          await client.query(
            `UPDATE payments SET note = $2 WHERE id = $1`,
            [payment.id, 'Razorpay paid after registration closed or registrations deleted. Check in Razorpay.'],
          );
          return 'closed';
        }
        await client.query(
          `UPDATE payments
              SET status = 'paid', method = 'razorpay', razorpay_payment_id = $2,
                  razorpay_order_id = coalesce($3, razorpay_order_id), paid_at = now(), applied_at = now()
            WHERE id = $1`,
          [payment.id, r.razorpayPaymentId, r.razorpayOrderId ?? null],
        );
        await client.query(`UPDATE registrations SET paid = true WHERE payment_id = $1`, [payment.id]);
        for (const reg of regs) {
          sendCompetitionExamDetails(comp, reg).catch(() => {});
        }
        return 'paid';
      }
      await client.query(
        `UPDATE payments
            SET status = 'paid', method = 'razorpay', razorpay_payment_id = $2,
                razorpay_order_id = coalesce($3, razorpay_order_id), paid_at = now()
          WHERE id = $1`,
        [payment.id, r.razorpayPaymentId, r.razorpayOrderId ?? null],
      );
      await applyPayment(client, payment.id);
      return 'paid';
    });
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

  /** "Change package at next renewal" (or null to clear it). */
  async setNextPackage(academyId, packageId) {
    await query(`UPDATE academies SET next_package_id = $2 WHERE id = $1`, [academyId, packageId]);
  },

  /**
   * The owner changes limits by hand, with a reason (D-1).
   * c = { studentLimit?, creditsLeft?, planEndsOn?, reason, ownerId, undoes? }
   * Each changed field gets its own row in limit_overrides; a credit
   * change also gets a credit history row.
   */
  async changeLimits(academyId, c) {
    return inTransaction(async (client) => {
      const academy = await lockAcademy(client, academyId);
      const changed = [];
      const log = async (field, oldValue, newValue) => {
        const { rows } = await client.query(
          `INSERT INTO limit_overrides (academy_id, owner_id, field, old_value, new_value, reason, undoes_override_id)
           VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
          [academyId, c.ownerId, field, oldValue, newValue, c.reason, c.undoes ?? null],
        );
        changed.push(field);
        return rows[0].id;
      };

      if (c.studentLimit !== undefined && c.studentLimit !== academy.student_limit) {
        await client.query(`UPDATE academies SET student_limit = $2 WHERE id = $1`, [
          academyId,
          c.studentLimit,
        ]);
        await log('student_limit', String(academy.student_limit), String(c.studentLimit));
      }

      const leftNow = academy.credits_total - academy.credits_used;
      if (c.creditsLeft !== undefined && c.creditsLeft !== leftNow) {
        const newTotal = academy.credits_used + c.creditsLeft;
        await client.query(`UPDATE academies SET credits_total = $2 WHERE id = $1`, [academyId, newTotal]);
        const overrideId = await log('credits_total', String(academy.credits_total), String(newTotal));
        await recordCreditChange(client, {
          academyId,
          change: c.creditsLeft - leftNow,
          reason: 'owner_change',
          limitOverrideId: overrideId,
          ownerId: c.ownerId,
          note: c.reason,
        });
      }

      if (c.planEndsAt !== undefined) {
        // planEndsAt is a full timestamp (undo) or a day (form): end of that day in India.
        const { rows } = await client.query(
          c.planEndsAt.length === 10
            ? `SELECT ((($1::date) + 1)::timestamp AT TIME ZONE 'Asia/Kolkata') - interval '1 second' AS t`
            : `SELECT $1::timestamptz AS t`,
          [c.planEndsAt],
        );
        const newEnd = rows[0].t;
        if (!academy.plan_ends_at || newEnd.getTime() !== new Date(academy.plan_ends_at).getTime()) {
          await client.query(
            `UPDATE academies
                SET plan_ends_at = $2,
                    status = CASE WHEN status = 'expired' AND $2 > now() THEN 'active' ELSE status END
              WHERE id = $1`,
            [academyId, newEnd],
          );
          await client.query(
            `UPDATE subscriptions SET ends_at = greatest($2, starts_at + interval '1 minute')
              WHERE id = (SELECT id FROM subscriptions WHERE academy_id = $1 ORDER BY starts_at DESC, id DESC LIMIT 1)`,
            [academyId, newEnd],
          );
          await log('plan_ends_at', academy.plan_ends_at?.toISOString() ?? null, newEnd.toISOString());
        }
      }
      return changed;
    });
  },

  /** Undo one limit change: put the old value back, as a new change. */
  async undoOverride(academyId, overrideId, ownerId) {
    const { rows } = await query(`SELECT * FROM limit_overrides WHERE id = $1 AND academy_id = $2`, [
      overrideId,
      academyId,
    ]);
    const o = rows[0];
    if (!o) throw new AppError(404, 'NOT_FOUND', 'No such change.');
    if (o.undone_at) throw new AppError(409, 'ALREADY_UNDONE', 'This change was already undone.');
    if (o.undoes_override_id) throw new AppError(409, 'IS_UNDO', 'This change is itself an undo.');
    const later = await query(
      `SELECT 1 FROM limit_overrides WHERE academy_id = $1 AND field = $2 AND id > $3 LIMIT 1`,
      [academyId, o.field, overrideId],
    );
    if (later.rowCount) {
      throw new AppError(409, 'NOT_LATEST', 'Only the latest change to this limit can be undone.');
    }
    const academy = (await query(`SELECT * FROM academies WHERE id = $1`, [academyId])).rows[0];
    const reason = `Undo: ${o.reason}`.slice(0, 300);
    const change = { reason, ownerId, undoes: o.id };
    if (o.field === 'student_limit') change.studentLimit = Number(o.old_value);
    if (o.field === 'credits_total') {
      const left = Number(o.old_value) - academy.credits_used;
      if (left < 0) {
        throw new AppError(
          409,
          'CREDITS_USED',
          'Some of these credits are already used, so it can’t be undone.',
        );
      }
      change.creditsLeft = left;
    }
    if (o.field === 'plan_ends_at') {
      if (!o.old_value) throw new AppError(409, 'NO_OLD_VALUE', 'There was no end date before this change.');
      change.planEndsAt = o.old_value;
    }
    await this.changeLimits(academyId, change);
    await query(`UPDATE limit_overrides SET undone_at = now() WHERE id = $1`, [overrideId]);
  },
};
