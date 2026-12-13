// AOS26: Billing module (deep module).
//
// Owns every Academy money and Subscription lifecycle rule:
//   - Sign-up first payment, Renew, Change Package, Add-on, Competition fee
//   - 18% GST calculation and splitting (base_amount_paise + gst_paise = amount_paise)
//   - D-26 ("no grace period"): active-plan checks use plan_ends_at > clock.now()
//   - Assessment Credits ledger (credit_history) and Limit Overrides (with undo)
//   - Payment queries, receipt numbers, and IST revenue series
//
// External dependencies (db, razorpay, clock, onCompetitionPaid) are injected at
// the seam so tests run against migrated PGLite + fake adapters with no global patching.

import { AppError } from '../utils/httpError.js';
import { gstFromBase, splitGstFromTotal } from '../utils/gst.js';
import { isoDate, requiredText, optionalText, wholeNumber } from '../utils/validate.js';

export const PLAN_MONTHS = [1, 3, 6, 12]; // D-36
export const PAID_BY = ['cash', 'upi', 'bank_transfer', 'cheque', 'other'];
export const CREDIT_REASONS = ['plan_grant', 'plan_ended', 'top_up', 'owner_change', 'assessment'];
const PAGE_SIZE = 25;

const IST_DAY = `(($1::date)::timestamp AT TIME ZONE 'Asia/Kolkata')`;

const PURPOSE_WORDS = {
  new: 'New',
  renew: 'Renew',
  upgrade: 'Change package',
  downgrade: 'Change package',
  addon: 'Add-on',
  competition_fee: 'Competition fee',
};

const REASON_WORDS = {
  plan_grant: 'Plan started',
  plan_ended: 'Plan ended',
  top_up: 'Top-up add-on',
  owner_change: 'Changed by owner',
  assessment: 'Assessment',
};

const PAYMENTS_SQL = `
  SELECT pm.*, a.name AS academy_name, p.name AS package_name, ad.name AS addon_name,
         c.name AS competition_name
    FROM payments pm
    JOIN academies a ON a.id = pm.academy_id
    LEFT JOIN packages p ON p.id = pm.package_id
    LEFT JOIN addons ad ON ad.id = pm.addon_id
    LEFT JOIN competitions c ON c.id = pm.competition_id`;

// ---- in-process helpers & validation ----------------------------------------

export function todayInIndia(now = new Date()) {
  return new Date(now.getTime() + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

function addDays(isoDay, days) {
  const d = new Date(`${isoDay}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function likeParam(text) {
  return `%${text.replace(/[\\%_]/g, (ch) => `\\${ch}`)}%`;
}

function proofImageInput(v) {
  if (v === undefined || v === null || v === '') return null;
  if (typeof v !== 'string' || !/^data:image\/(jpeg|png);base64,/.test(v) || v.length > 2_000_000) {
    throw new AppError(
      400,
      'INVALID_IMAGE',
      'The proof picture must be a JPG or PNG under 1.5 MB.',
      'proofImage',
    );
  }
  return v;
}

/** Validates manual payment details (paidOn, paidBy, reference, note, proofImage). */
export function paidInput(b = {}, now = new Date()) {
  const paidOn = isoDate(b.paidOn, 'paidOn', { label: 'Paid on' });
  if (paidOn > todayInIndia(now)) {
    throw new AppError(400, 'INVALID_DATE', "The date paid can't be in the future.", 'paidOn');
  }
  if (!PAID_BY.includes(b.paidBy)) {
    throw new AppError(400, 'REQUIRED', 'Choose how it was paid.', 'paidBy');
  }
  return {
    paidOn,
    paidBy: b.paidBy,
    reference: optionalText(b.reference, 'reference', { max: 100 }),
    note: optionalText(b.note, 'note', { max: 300 }),
    proofImage: proofImageInput(b.proofImage),
  };
}

/**
 * Prorated price + 18% GST and credit difference for a mid-plan Package change.
 * Downgrades cost nothing extra (no refunds in version 1).
 */
export function changeQuote({ fromPackage, toPackage, days }) {
  const priceDiff = (toPackage.price_per_month_paise - fromPackage.price_per_month_paise) * (days / 30);
  const baseAmountPaise = Math.max(0, Math.round(priceDiff / 100) * 100);
  const gstPaise = gstFromBase(baseAmountPaise);
  const amountPaise = baseAmountPaise + gstPaise;
  const credits = Math.round((toPackage.credits_per_month - fromPackage.credits_per_month) * (days / 30));
  return { baseAmountPaise, gstPaise, amountPaise, credits, days };
}

const RANGE_DAYS = { '7d': 7, '30d': 30, '3m': 91, '12m': 365 };

export function revenueRange(q = {}, now = new Date()) {
  const range = q.range ?? '30d';
  let from;
  let to;
  if (range === 'custom') {
    from = isoDate(q.from, 'from', { label: 'From date' });
    to = isoDate(q.to, 'to', { label: 'To date' });
    if (from > to) throw new AppError(400, 'INVALID', 'The From date must be before the To date.', 'from');
    if (addDays(from, 366 * 3) < to) throw new AppError(400, 'INVALID', 'Choose 3 years or less.', 'from');
  } else {
    const days = RANGE_DAYS[range];
    if (!days) throw new AppError(400, 'INVALID', 'Choose 7d, 30d, 3m, 12m or custom.', 'range');
    to = todayInIndia(now);
    from = addDays(to, -(days - 1));
  }
  const spanDays = (new Date(to) - new Date(from)) / 86400000 + 1;
  return { range, from, to, bucket: spanDays <= 62 ? 'day' : 'month' };
}

export function creditFilters(q = {}) {
  const f = {};
  if (q.reason) {
    if (!CREDIT_REASONS.includes(q.reason)) {
      throw new AppError(400, 'INVALID', 'Choose a reason from the list.', 'reason');
    }
    f.reason = q.reason;
  }
  if (q.from) f.from = isoDate(q.from, 'from', { label: 'From' });
  if (q.to) f.to = isoDate(q.to, 'to', { label: 'To' });
  if (f.from && f.to && f.from > f.to) {
    throw new AppError(400, 'INVALID_DATE', "'From' must be on or before 'To'.", 'from');
  }
  return f;
}

export function describePayment(row) {
  const what = row.addon_name ?? row.competition_name ?? row.package_name;
  return what ? `${PURPOSE_WORDS[row.purpose]} · ${what}` : PURPOSE_WORDS[row.purpose];
}

export function receiptNumber(payment) {
  if (payment.status !== 'paid') return null;
  return `MT-R-${String(payment.id).padStart(6, '0')}`;
}

export function paymentOut(row) {
  return {
    id: Number(row.id),
    academyId: Number(row.academy_id),
    academyName: row.academy_name,
    purpose: row.purpose,
    description: describePayment(row),
    packageName: row.package_name ?? null,
    months: row.months ?? null,
    addonName: row.addon_name ?? null,
    baseAmountPaise: row.base_amount_paise ?? null,
    gstPaise: row.gst_paise ?? null,
    amountPaise: row.amount_paise,
    status: row.status,
    method: row.method,
    paidBy: row.paid_by ?? null,
    reference: row.reference,
    note: row.note,
    razorpayPaymentId: row.razorpay_payment_id,
    razorpayLinkUrl: row.razorpay_link_url ?? null,
    paidAt: row.paid_at,
    createdAt: row.created_at,
  };
}

// ---- Billing module factory --------------------------------------------------

export function createBilling({
  db,
  razorpay,
  clock = { now: () => new Date() },
  onCompetitionPaid = async () => 'paid',
}) {
  const now = () => clock.now();

  /** D-26: an Academy is active only while status === 'active' and plan_ends_at > now(). */
  function isPlanActive(academy, at = now()) {
    return (
      academy.status === 'active' &&
      academy.plan_ends_at !== null &&
      academy.plan_ends_at !== undefined &&
      new Date(academy.plan_ends_at) > at
    );
  }

  async function lockAcademy(client, academyId) {
    const { rows } = await client.query(`SELECT * FROM academies WHERE id = $1 FOR UPDATE`, [academyId]);
    if (!rows[0]) throw new AppError(404, 'NOT_FOUND', 'No such academy.');
    return rows[0];
  }

  async function countActiveStudents(client, academyId) {
    const { rows } = await client.query(`SELECT count(*)::int AS n FROM students WHERE academy_id = $1`, [
      academyId,
    ]);
    return rows[0].n;
  }

  async function findPackage(client, id) {
    return (await client.query(`SELECT * FROM packages WHERE id = $1`, [id])).rows[0];
  }

  async function usablePackage(client, packageId, { field = 'packageId', firstPayment = false } = {}) {
    const id = Number(packageId);
    const pkg = Number.isInteger(id) ? await findPackage(client, id) : undefined;
    if (!pkg) throw new AppError(400, 'REQUIRED', 'Choose a package.', field);
    if (pkg.retired_at) {
      throw new AppError(400, 'RETIRED', `${pkg.name} is retired. Choose another package.`, field);
    }
    if (pkg.price_per_month_paise === null || !pkg.student_limit || !pkg.credits_per_month) {
      const msg = firstPayment
        ? `Set the price and limits of ${pkg.name} on the Packages page first.`
        : `Set the price and limits of ${pkg.name} first.`;
      throw new AppError(400, 'PACKAGE_NOT_SET', msg, field);
    }
    return pkg;
  }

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

  function daysLeftFrom(academy, at = now()) {
    if (!academy.plan_ends_at) return 0;
    const diff = new Date(academy.plan_ends_at).getTime() - at.getTime();
    return Math.max(0, Math.ceil(diff / 86_400_000));
  }

  async function recordCreditChange(client, entry) {
    if (!CREDIT_REASONS.includes(entry.reason)) {
      throw new Error(`Unknown credit change reason "${entry.reason}"`);
    }
    await client.query(
      `INSERT INTO credit_history (academy_id, change, reason, balance_after, subscription_id,
                                   payment_id, limit_override_id, assessment_id, attempt_id,
                                   owner_id, note)
       SELECT a.id, $2, $3, a.credits_total - a.credits_used, $4, $5, $6, $7, $8, $9, $10
         FROM academies a
        WHERE a.id = $1`,
      [
        entry.academyId,
        entry.change,
        entry.reason,
        entry.subscriptionId ?? null,
        entry.paymentId ?? null,
        entry.limitOverrideId ?? null,
        entry.assessmentId ?? null,
        entry.attemptId ?? null,
        entry.ownerId ?? null,
        entry.note ?? null,
      ],
    );
  }

  async function findPaymentRow(client, id) {
    return (await client.query(`${PAYMENTS_SQL} WHERE pm.id = $1`, [id])).rows[0];
  }

  // ---- applying settled payments -------------------------------------------

  async function applyRenewal(client, payment, at) {
    const academy = await lockAcademy(client, payment.academy_id);
    const pkg = await findPackage(client, payment.package_id);
    const days = daysLeftFrom(academy, at);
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
              plan_ends_at = $6::timestamptz + make_interval(months => $4, days => $5),
              next_package_id = NULL
        WHERE id = $1
        RETURNING plan_ends_at`,
      [academy.id, pkg.student_limit, credits, payment.months, days, at.toISOString()],
    );
    const sub = await client.query(
      `INSERT INTO subscriptions (academy_id, package_id, payment_id, months, price_per_month_paise,
                                  total_paise, starts_at, ends_at, credits_granted)
       VALUES ($1, $2, $3, $4, $5, $6, $7::timestamptz, $8, $9) RETURNING id`,
      [
        academy.id,
        pkg.id,
        payment.id,
        payment.months,
        pkg.price_per_month_paise,
        payment.amount_paise,
        at.toISOString(),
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

  async function applyPackageChange(client, payment, at) {
    const academy = await lockAcademy(client, payment.academy_id);
    if (!isPlanActive(academy, at)) {
      throw new AppError(409, 'NOT_ACTIVE', 'The plan has ended. Renew on the new package instead.');
    }
    const from = await currentPackage(client, academy.id);
    const to = await findPackage(client, payment.package_id);
    const days = daysLeftFrom(academy, at);
    const creditsDelta =
      payment.credits_delta ?? changeQuote({ fromPackage: from, toPackage: to, days }).credits;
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
       SELECT $1, $2, $3, $4, $5, $6, $8::timestamptz, greatest(plan_ends_at, $8::timestamptz + interval '1 minute'), $7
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
        at.toISOString(),
      ],
    );
    const newSubId = sub.rows[0].id;
    // Carry active Add-ons forward onto the new Subscription row so Package usage counts stay exact.
    if (from?.subscription_id) {
      await client.query(`UPDATE subscription_addons SET subscription_id = $2 WHERE subscription_id = $1`, [
        from.subscription_id,
        newSubId,
      ]);
    }
    if (creditChange !== 0) {
      await recordCreditChange(client, {
        academyId: academy.id,
        change: creditChange,
        reason: 'plan_grant',
        subscriptionId: newSubId,
        paymentId: payment.id,
        note: `Changed from ${from.name} to ${to.name} with ${days} days left.`,
      });
    }
  }

  async function applyAddon(client, payment, at) {
    const academy = await lockAcademy(client, payment.academy_id);
    if (!isPlanActive(academy, at)) {
      throw new AppError(409, 'NOT_ACTIVE', 'Add-ons need a running plan. Renew the plan first.');
    }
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

  async function applyPayment(client, paymentId, at) {
    const { rows } = await client.query(
      `UPDATE payments SET applied_at = now()
        WHERE id = $1 AND status = 'paid' AND applied_at IS NULL
        RETURNING *`,
      [paymentId],
    );
    const payment = rows[0];
    if (!payment) return 'already';
    if (payment.purpose === 'renew') await applyRenewal(client, payment, at);
    else if (payment.purpose === 'upgrade' || payment.purpose === 'downgrade') {
      await applyPackageChange(client, payment, at);
    } else if (payment.purpose === 'addon') await applyAddon(client, payment, at);
    else if (payment.purpose === 'competition_fee') {
      return (await onCompetitionPaid(client, payment)) ?? 'paid';
    }
    return 'paid';
  }

  async function insertAndApplyPayment(client, p, at) {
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
          p.baseAmountPaise ?? null,
          p.gstPaise ?? null,
          p.creditsDelta ?? null,
          isPaid ? 'paid' : 'pending',
          p.packageId ?? null,
          p.months ?? null,
          p.addonId ?? null,
          p.competitionId ?? null,
          p.registrationsCount ?? null,
          isPaid ? (p.ownerId ?? null) : null,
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
    const paymentId = rows[0].id;
    if (isPaid) await applyPayment(client, paymentId, at);
    return paymentId;
  }

  async function attachRazorpayLink(paymentId) {
    const payment = await db.query(`${PAYMENTS_SQL} WHERE pm.id = $1`, [paymentId]).then((r) => r.rows[0]);
    if (!payment) throw new AppError(404, 'NOT_FOUND', 'No such payment.');
    if (payment.status !== 'pending') {
      throw new AppError(409, 'NOT_PENDING', 'This payment is no longer waiting.');
    }
    if (payment.razorpay_link_url) return paymentOut(payment);
    if (payment.amount_paise < 100) {
      throw new AppError(400, 'TOO_SMALL', 'Razorpay needs at least ₹1.');
    }
    const academy = (
      await db.query(`SELECT name, email, phone FROM academies WHERE id = $1`, [payment.academy_id])
    ).rows[0];
    const link = await razorpay.createLink({
      paymentId: Number(paymentId),
      amountPaise: payment.amount_paise,
      description: `${academy.name}: ${describePayment(payment)}`,
      academy: { name: academy.name, email: academy.email, phone: academy.phone },
    });
    await db.query(
      `UPDATE payments SET method = 'razorpay', razorpay_link_id = $2, razorpay_link_url = $3
        WHERE id = $1 AND status = 'pending'`,
      [paymentId, link.id, link.url],
    );
    return paymentOut(await db.query(`${PAYMENTS_SQL} WHERE pm.id = $1`, [paymentId]).then((r) => r.rows[0]));
  }

  function resolveSettlement(settlement, at) {
    if (!settlement || settlement.mode === 'pending') return { mode: 'pending', paid: null };
    if (settlement.mode === 'manual') {
      return {
        mode: 'manual',
        paid: paidInput(settlement, at),
        ownerId: settlement.ownerId ?? null,
        amountPaise: settlement.amountPaise,
      };
    }
    if (settlement.mode === 'razorpay') return { mode: 'razorpay', paid: null };
    throw new AppError(400, 'INVALID', 'Invalid settlement mode.');
  }

  // ---- public interface ----------------------------------------------------

  return {
    /**
     * Activates an Academy's first Subscription (Sign-up first payment).
     * Accepts `{ tx }` when called inside `academyStore.create` so profile + plan
     * commit atomically.
     */
    async startFirstSubscription(input, { tx } = {}) {
      const at = now();
      const run = async (client) => {
        const pkg = await usablePackage(client, input.packageId, { firstPayment: true });
        if (!PLAN_MONTHS.includes(input.months)) {
          throw new AppError(400, 'INVALID', 'Choose 1, 3, 6 or 12 months.', 'months');
        }
        const paid = paidInput(input.paid ?? input, at);
        const amountPaise = wholeNumber(input.amountPaise, 'amountPaise', { label: 'Amount' });
        const { baseAmountPaise, gstPaise } = splitGstFromTotal(amountPaise);
        const credits = pkg.credits_per_month * input.months;

        const updated = await client.query(
          `UPDATE academies
              SET status = 'active', student_limit = $2, credits_total = $3, credits_used = 0,
                  plan_ends_at = $4::timestamptz + make_interval(months => $5)
            WHERE id = $1 AND status = 'pending_payment'
            RETURNING plan_ends_at`,
          [input.academyId, pkg.student_limit, credits, at.toISOString(), input.months],
        );
        if (!updated.rowCount) {
          throw new AppError(409, 'ALREADY_PAID', 'This academy has already paid for its first plan.');
        }

        const note = paid.note ?? optionalText(input.note, 'note', { max: 300 });
        const payment = await client.query(
          `INSERT INTO payments (academy_id, purpose, amount_paise, base_amount_paise, gst_paise,
                                 status, method, paid_by, recorded_by_owner_id, reference, note,
                                 proof_image, paid_at, applied_at)
           VALUES ($1, 'new', $2, $3, $4, 'paid', 'manual', $5, $6, $7, $8, $9,
                   ($10::date)::timestamp AT TIME ZONE 'Asia/Kolkata', now())
           RETURNING id`,
          [
            input.academyId,
            amountPaise,
            baseAmountPaise,
            gstPaise,
            paid.paidBy,
            input.ownerId,
            paid.reference,
            note,
            paid.proofImage ?? null,
            paid.paidOn,
          ],
        );
        const sub = await client.query(
          `INSERT INTO subscriptions (academy_id, package_id, payment_id, months, price_per_month_paise,
                                      total_paise, starts_at, ends_at, credits_granted)
           VALUES ($1, $2, $3, $4, $5, $6, $7::timestamptz, $8, $9)
           RETURNING id`,
          [
            input.academyId,
            pkg.id,
            payment.rows[0].id,
            input.months,
            pkg.price_per_month_paise,
            amountPaise,
            at.toISOString(),
            updated.rows[0].plan_ends_at,
            credits,
          ],
        );
        if (credits > 0) {
          await recordCreditChange(client, {
            academyId: input.academyId,
            change: credits,
            reason: 'plan_grant',
            subscriptionId: sub.rows[0].id,
            paymentId: payment.rows[0].id,
          });
        }
        return {
          payment: paymentOut(await findPaymentRow(client, payment.rows[0].id)),
          subscriptionId: Number(sub.rows[0].id),
          planEndsAt: updated.rows[0].plan_ends_at,
        };
      };

      return tx ? run(tx) : db.inTransaction(run);
    },

    async renew({ academyId, packageId, months, settlement }) {
      const at = now();
      const settled = resolveSettlement(settlement, at);
      const paymentId = await db.inTransaction(async (client) => {
        const academy = await lockAcademy(client, academyId);
        if (academy.status === 'pending_payment') {
          throw new AppError(
            409,
            'NOT_STARTED',
            'This academy has no plan yet. Mark its first payment as paid.',
          );
        }
        const pkg = await usablePackage(client, packageId);
        if (!PLAN_MONTHS.includes(months)) {
          throw new AppError(400, 'INVALID', 'Choose 1, 3, 6 or 12 months.', 'months');
        }
        const baseAmountPaise = pkg.price_per_month_paise * months;
        const gstPaise = gstFromBase(baseAmountPaise);
        return insertAndApplyPayment(
          client,
          {
            academyId,
            purpose: 'renew',
            packageId: pkg.id,
            months,
            baseAmountPaise,
            gstPaise,
            amountPaise: baseAmountPaise + gstPaise,
            ownerId: settled.ownerId,
            paid: settled.paid,
          },
          at,
        );
      });
      if (settled.mode === 'razorpay') return { payment: await attachRazorpayLink(paymentId) };
      return {
        payment: paymentOut(
          await db.query(`${PAYMENTS_SQL} WHERE pm.id = $1`, [paymentId]).then((r) => r.rows[0]),
        ),
      };
    },

    async quotePackageChange({ academyId, packageId }) {
      const at = now();
      return db.inTransaction(async (client) => {
        const academy = await lockAcademy(client, academyId);
        const to = await usablePackage(client, packageId);
        const from = await currentPackage(client, academyId);
        if (!from) throw new AppError(409, 'NOT_STARTED', 'This academy has no plan yet.');
        const days = daysLeftFrom(academy, at);
        const quote = changeQuote({ fromPackage: from, toPackage: to, days });
        const studentsUsed = await countActiveStudents(client, academyId);
        return {
          from: { id: Number(from.id), name: from.name, studentLimit: from.student_limit },
          to: {
            id: Number(to.id),
            name: to.name,
            studentLimit: to.student_limit,
            creditsPerMonth: to.credits_per_month,
          },
          daysLeft: days,
          baseAmountPaise: quote.baseAmountPaise,
          gstPaise: quote.gstPaise,
          amountPaise: quote.amountPaise,
          creditsChange: quote.credits,
          studentsFit: studentsUsed <= to.student_limit,
          planEndsAt: academy.plan_ends_at,
        };
      });
    },

    async changePackage({ academyId, packageId, when, settlement }) {
      const at = now();
      if (when !== 'now' && when !== 'next_renewal') {
        throw new AppError(400, 'INVALID', 'Choose when the change happens.', 'when');
      }
      const settled = when === 'now' ? resolveSettlement(settlement, at) : null;

      const outcome = await db.inTransaction(async (client) => {
        const academy = await lockAcademy(client, academyId);
        const to = await usablePackage(client, packageId);
        const from = await currentPackage(client, academyId);
        if (!from) throw new AppError(409, 'NOT_STARTED', 'This academy has no plan yet.');
        if (Number(from.id) === Number(to.id)) {
          throw new AppError(400, 'SAME', `${academy.name} is already on ${to.name}.`, 'packageId');
        }
        const studentsUsed = await countActiveStudents(client, academyId);
        if (when === 'next_renewal') {
          if (studentsUsed > to.student_limit) {
            throw new AppError(
              409,
              'STUDENTS_DONT_FIT',
              `${academy.name} has ${studentsUsed} students and ${to.name} allows ${to.student_limit}.`,
              'packageId',
            );
          }
          await client.query(`UPDATE academies SET next_package_id = $2 WHERE id = $1`, [academyId, to.id]);
          return { academy: { nextPackageId: Number(to.id), nextPackageName: to.name }, paymentId: null };
        }

        if (!isPlanActive(academy, at)) {
          throw new AppError(
            409,
            'NOT_ACTIVE',
            'The plan has ended. Renew on the new package instead.',
            'when',
          );
        }
        if (studentsUsed > to.student_limit) {
          throw new AppError(
            409,
            'STUDENTS_DONT_FIT',
            `${academy.name} has ${studentsUsed} students and ${to.name} allows ${to.student_limit}. Pick "At next renewal" instead.`,
            'packageId',
          );
        }
        const days = daysLeftFrom(academy, at);
        const quote = changeQuote({ fromPackage: from, toPackage: to, days });
        const isUp = to.price_per_month_paise >= from.price_per_month_paise;
        const paid =
          quote.amountPaise === 0
            ? { paidOn: todayInIndia(at), paidBy: null, reference: null, note: 'Nothing to pay.' }
            : settled.paid;

        const paymentId = await insertAndApplyPayment(
          client,
          {
            academyId,
            purpose: isUp ? 'upgrade' : 'downgrade',
            packageId: to.id,
            baseAmountPaise: quote.baseAmountPaise,
            gstPaise: quote.gstPaise,
            amountPaise: quote.amountPaise,
            creditsDelta: quote.credits,
            ownerId: settled.ownerId,
            paid,
          },
          at,
        );
        return { paymentId, autoSettled: quote.amountPaise === 0 };
      });

      if (!outcome.paymentId) return { academy: outcome.academy, payment: null };
      if (!outcome.autoSettled && settled.mode === 'razorpay') {
        return { payment: await attachRazorpayLink(outcome.paymentId) };
      }
      return {
        payment: paymentOut(
          await db.query(`${PAYMENTS_SQL} WHERE pm.id = $1`, [outcome.paymentId]).then((r) => r.rows[0]),
        ),
      };
    },

    async buyAddon({ academyId, addonId, settlement }) {
      const at = now();
      const settled = resolveSettlement(settlement, at);
      const paymentId = await db.inTransaction(async (client) => {
        const academy = await lockAcademy(client, academyId);
        if (!isPlanActive(academy, at)) {
          throw new AppError(409, 'NOT_ACTIVE', 'Add-ons need a running plan. Renew the plan first.');
        }
        const addon = Number.isInteger(addonId)
          ? (await client.query(`SELECT * FROM addons WHERE id = $1`, [addonId])).rows[0]
          : undefined;
        if (!addon || !addon.is_offered) {
          throw new AppError(400, 'REQUIRED', 'Choose an add-on.', 'addonId');
        }
        let baseAmountPaise;
        let gstPaise;
        let amountPaise;
        if (settled.mode === 'manual' && settled.amountPaise !== undefined) {
          amountPaise = wholeNumber(settled.amountPaise, 'amountPaise', { label: 'Amount' });
          ({ baseAmountPaise, gstPaise } = splitGstFromTotal(amountPaise));
        } else {
          baseAmountPaise = addon.price_paise;
          gstPaise = gstFromBase(baseAmountPaise);
          amountPaise = baseAmountPaise + gstPaise;
        }
        return insertAndApplyPayment(
          client,
          {
            academyId,
            purpose: 'addon',
            addonId: addon.id,
            baseAmountPaise,
            gstPaise,
            amountPaise,
            ownerId: settled.ownerId,
            paid: settled.paid,
          },
          at,
        );
      });
      if (settled.mode === 'razorpay') return { payment: await attachRazorpayLink(paymentId) };
      return {
        payment: paymentOut(
          await db.query(`${PAYMENTS_SQL} WHERE pm.id = $1`, [paymentId]).then((r) => r.rows[0]),
        ),
      };
    },

    /**
     * Creates (and optionally settles or creates a Razorpay link for) a Competition fee Payment.
     * `feePerStudentPaise` is before 18% GST; ₹0 produces a 0-paise payment.
     */
    async createCompetitionPayment({
      academyId,
      competitionId,
      registrationCount,
      feePerStudentPaise,
      settlement,
      onCreated,
    }) {
      const at = now();
      const settled = resolveSettlement(settlement, at);
      if (settled.mode === 'razorpay' && !razorpay.isReady()) {
        throw new AppError(503, 'RAZORPAY_NOT_SET_UP', 'Online payment is not set up.');
      }
      const baseAmountPaise = feePerStudentPaise * registrationCount;
      const gstPaise = gstFromBase(baseAmountPaise);
      const amountPaise = baseAmountPaise + gstPaise;
      if (settled.mode === 'razorpay' && amountPaise < 100) {
        throw new AppError(400, 'TOO_SMALL', 'Razorpay needs at least ₹1.');
      }

      const paymentId = await db.inTransaction(async (client) => {
        await lockAcademy(client, academyId);
        const id = await insertAndApplyPayment(
          client,
          {
            academyId,
            purpose: 'competition_fee',
            competitionId,
            registrationsCount: registrationCount,
            baseAmountPaise,
            gstPaise,
            amountPaise,
            ownerId: settled.ownerId,
            paid: settled.paid,
          },
          at,
        );
        if (onCreated) await onCreated(client, id);
        return id;
      });

      if (settled.mode === 'razorpay') return { payment: await attachRazorpayLink(paymentId) };
      return {
        payment: paymentOut(
          await db.query(`${PAYMENTS_SQL} WHERE pm.id = $1`, [paymentId]).then((r) => r.rows[0]),
        ),
      };
    },

    /** Marks a waiting Payment as paid by hand. Never overwrites amount_paise. */
    async markPaid({ paymentId, paid: rawPaid, ownerId, expectedAcademyId }) {
      const at = now();
      const paid = paidInput(rawPaid, at);
      const existing = await db
        .query(`SELECT * FROM payments WHERE id = $1`, [paymentId])
        .then((r) => r.rows[0]);
      if (!existing) throw new AppError(404, 'NOT_FOUND', 'No such payment.');
      if (expectedAcademyId !== undefined && Number(existing.academy_id) !== Number(expectedAcademyId)) {
        throw new AppError(400, 'REQUIRED', 'Choose what it pays for.', 'for');
      }
      if (existing.status !== 'pending') {
        throw new AppError(409, 'NOT_PENDING', 'This payment is no longer waiting. Refresh to see it.');
      }
      if (existing.razorpay_link_id) {
        try {
          await razorpay.cancelLink(existing.razorpay_link_id);
        } catch (err) {
          throw new AppError(
            409,
            'LINK_NOT_CANCELLED',
            `The Razorpay link couldn't be cancelled, so it may have been paid already. Check Razorpay, then refresh. (${err.message})`,
          );
        }
        await db.query(
          `UPDATE payments SET method = 'manual', razorpay_link_id = NULL, razorpay_link_url = NULL
            WHERE id = $1 AND status = 'pending'`,
          [paymentId],
        );
      }

      await db.inTransaction(async (client) => {
        const { rows } = await client.query(
          `UPDATE payments
              SET status = 'paid', method = 'manual', recorded_by_owner_id = $2, paid_by = $3,
                  reference = $4, note = coalesce($5, note),
                  paid_at = ${IST_DAY.replace('$1', '$6')}, proof_image = coalesce($7, proof_image)
            WHERE id = $1 AND status = 'pending'
            RETURNING id`,
          [
            paymentId,
            ownerId,
            paid.paidBy,
            paid.reference,
            paid.note ?? null,
            paid.paidOn,
            paid.proofImage ?? null,
          ],
        );
        if (!rows[0]) {
          throw new AppError(409, 'NOT_PENDING', 'This payment is no longer waiting. Refresh to see it.');
        }
        const applied = await applyPayment(client, paymentId, at);
        if (applied === 'closed') {
          throw new AppError(409, 'CLOSED', 'Registration has already closed.');
        }
      });

      return {
        payment: paymentOut(
          await db.query(`${PAYMENTS_SQL} WHERE pm.id = $1`, [paymentId]).then((r) => r.rows[0]),
        ),
      };
    },

    async createRazorpayLink({ paymentId }) {
      return { payment: await attachRazorpayLink(paymentId) };
    },

    async handleRazorpayWebhook({ rawBody, signature, event }) {
      if (!razorpay.verifyWebhook(rawBody, signature)) {
        throw new AppError(400, 'BAD_SIGNATURE', 'Signature check failed.');
      }
      const ev = event ?? {};
      const link = ev.payload?.payment_link?.entity ?? {};
      const pay = ev.payload?.payment?.entity ?? {};

      if (
        ev.event === 'payment_link.expired' ||
        ev.event === 'payment_link.cancelled' ||
        ev.event === 'payment.failed'
      ) {
        const linkId = link.id ?? null;
        const orderId = pay.order_id ?? link.order_id ?? null;
        const reason = pay.error_description ?? `Razorpay: ${ev.event}`;
        if (!linkId && !orderId) return { ok: true, result: 'unknown' };
        const { rowCount } = await db.query(
          `UPDATE payments
              SET status = 'failed', note = coalesce($3, note)
            WHERE status = 'pending'
              AND (($1::text IS NOT NULL AND razorpay_link_id = $1)
                   OR ($2::text IS NOT NULL AND razorpay_order_id = $2))`,
          [linkId, orderId, reason],
        );
        return { ok: true, result: rowCount ? 'failed' : 'unknown' };
      }

      if (ev.event !== 'payment_link.paid') {
        return { ok: true, ignored: ev.event ?? 'unknown' };
      }

      const at = now();
      const linkId = link.id;
      const razorpayPaymentId = pay.id;
      const razorpayOrderId = pay.order_id ?? link.order_id ?? null;
      const amountPaise = pay.amount ?? link.amount_paid;

      const result = await db.inTransaction(async (client) => {
        const found = await client.query(`SELECT * FROM payments WHERE razorpay_link_id = $1 FOR UPDATE`, [
          linkId,
        ]);
        const payment = found.rows[0];
        if (!payment) return 'unknown';
        if (payment.status === 'paid') return 'already';
        if (amountPaise !== payment.amount_paise) {
          await client.query(`UPDATE payments SET note = $2 WHERE id = $1`, [
            payment.id,
            `Razorpay paid ${amountPaise} paise, expected ${payment.amount_paise}. Check in Razorpay.`,
          ]);
          return 'mismatch';
        }
        // D-26: delayed mid-plan Add-on or Package change cannot apply onto an expired Subscription.
        if (['addon', 'upgrade', 'downgrade'].includes(payment.purpose)) {
          const academy = await lockAcademy(client, payment.academy_id);
          if (!isPlanActive(academy, at)) {
            await client.query(`UPDATE payments SET note = $2 WHERE id = $1`, [
              payment.id,
              'Razorpay paid after the plan expired. Renew or extend the plan, then check in Razorpay.',
            ]);
            return 'held_expired';
          }
        }
        if (payment.purpose === 'competition_fee') {
          const outcome = await onCompetitionPaid(client, payment, { fromWebhook: true });
          if (outcome === 'closed') {
            await client.query(`UPDATE payments SET note = $2 WHERE id = $1`, [
              payment.id,
              'Razorpay paid after registration closed or registrations deleted. Check in Razorpay.',
            ]);
            return 'closed';
          }
          await client.query(
            `UPDATE payments
                SET status = 'paid', method = 'razorpay', razorpay_payment_id = $2,
                    razorpay_order_id = coalesce($3, razorpay_order_id), paid_at = now(), applied_at = now()
              WHERE id = $1`,
            [payment.id, razorpayPaymentId, razorpayOrderId],
          );
          return 'paid';
        }

        await client.query(
          `UPDATE payments
              SET status = 'paid', method = 'razorpay', razorpay_payment_id = $2,
                  razorpay_order_id = coalesce($3, razorpay_order_id), paid_at = now()
            WHERE id = $1`,
          [payment.id, razorpayPaymentId, razorpayOrderId],
        );
        await applyPayment(client, payment.id, at);
        return 'paid';
      });

      return { ok: true, result };
    },

    // ---- Limit Overrides & Assessment Credits ------------------------------

    async changeLimits({ academyId, studentLimit, creditsLeft, planEndsOn, reason, ownerId }) {
      const at = now();
      const cleanReason = requiredText(reason, 'reason', { label: 'Reason', max: 300 });
      const checkedStudents =
        studentLimit !== undefined
          ? wholeNumber(studentLimit, 'studentLimit', { label: 'Students' })
          : undefined;
      const checkedCredits =
        creditsLeft !== undefined
          ? wholeNumber(creditsLeft, 'creditsLeft', { label: 'Credits left' })
          : undefined;
      const checkedPlanEnds =
        planEndsOn !== undefined ? isoDate(planEndsOn, 'planEndsOn', { label: 'End date' }) : undefined;

      const changed = await db.inTransaction((client) =>
        applyLimitChanges(client, {
          academyId,
          studentLimit: checkedStudents,
          creditsLeft: checkedCredits,
          planEndsAt: checkedPlanEnds,
          reason: cleanReason,
          ownerId,
          at,
        }),
      );
      if (!changed.length) throw new AppError(400, 'NOTHING_CHANGED', 'Nothing was changed.', 'studentLimit');
      return { changed };
    },

    async undoLimitOverride({ academyId, overrideId, ownerId }) {
      const at = now();
      await db.inTransaction(async (client) => {
        const academy = await lockAcademy(client, academyId);
        const { rows } = await client.query(
          `SELECT * FROM limit_overrides WHERE id = $1 AND academy_id = $2 FOR UPDATE`,
          [overrideId, academyId],
        );
        const o = rows[0];
        if (!o) throw new AppError(404, 'NOT_FOUND', 'No such change.');
        if (o.undone_at) throw new AppError(409, 'ALREADY_UNDONE', 'This change was already undone.');
        if (o.undoes_override_id) throw new AppError(409, 'IS_UNDO', 'This change is itself an undo.');
        const later = await client.query(
          `SELECT 1 FROM limit_overrides WHERE academy_id = $1 AND field = $2 AND id > $3 LIMIT 1`,
          [academyId, o.field, overrideId],
        );
        if (later.rowCount) {
          throw new AppError(409, 'NOT_LATEST', 'Only the latest change to this limit can be undone.');
        }

        const reason = `Undo: ${o.reason}`.slice(0, 300);
        const change = { academyId, reason, ownerId, undoes: o.id, at };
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
          if (!o.old_value)
            throw new AppError(409, 'NO_OLD_VALUE', 'There was no end date before this change.');
          change.planEndsAt = o.old_value;
        }
        await applyLimitChanges(client, change);
        await client.query(`UPDATE limit_overrides SET undone_at = now() WHERE id = $1`, [overrideId]);
      });
      return { ok: true };
    },

    async getLimits({ academyId, filters = {} }) {
      const f = creditFilters(filters);
      const where = ['h.academy_id = $1'];
      const params = [academyId];
      const add = (sql, value) => {
        params.push(value);
        where.push(sql.replaceAll('?', `$${params.length}`));
      };
      if (f.reason) add('h.reason = ?', f.reason);
      if (f.from) add(`(h.created_at AT TIME ZONE 'Asia/Kolkata')::date >= ?::date`, f.from);
      if (f.to) add(`(h.created_at AT TIME ZONE 'Asia/Kolkata')::date <= ?::date`, f.to);

      const [historyRes, overridesRes] = await Promise.all([
        db.query(
          `SELECT h.id, h.change, h.reason, h.balance_after, h.note, h.created_at, h.limit_override_id,
                  h.assessment_id, t.name AS assessment_name
             FROM credit_history h
             LEFT JOIN assessments t ON t.id = h.assessment_id
            WHERE ${where.join(' AND ')}
            ORDER BY h.created_at DESC, h.id DESC`,
          params,
        ),
        db.query(`SELECT * FROM limit_overrides WHERE academy_id = $1 ORDER BY created_at DESC, id DESC`, [
          academyId,
        ]),
      ]);

      const overrides = overridesRes.rows;
      const latestByField = {};
      for (const o of overrides) latestByField[o.field] ??= Number(o.id);
      const undoable = new Set(
        overrides
          .filter((o) => !o.undone_at && !o.undoes_override_id && latestByField[o.field] === Number(o.id))
          .map((o) => Number(o.id)),
      );

      return {
        creditHistory: historyRes.rows.map((h) => ({
          id: Number(h.id),
          change: h.change,
          reason: h.reason,
          reasonText:
            h.reason === 'assessment' && h.assessment_name
              ? `Assessment: ${h.assessment_name}`
              : REASON_WORDS[h.reason],
          note: h.note,
          balanceAfter: h.balance_after,
          createdAt: h.created_at,
          changeId: h.limit_override_id ? Number(h.limit_override_id) : null,
          canUndo: h.limit_override_id ? undoable.has(Number(h.limit_override_id)) : false,
        })),
        changes: overrides.map((o) => ({
          id: Number(o.id),
          field: o.field,
          oldValue: o.old_value,
          newValue: o.new_value,
          reason: o.reason,
          createdAt: o.created_at,
          undoneAt: o.undone_at,
          isUndo: Boolean(o.undoes_override_id),
          canUndo: undoable.has(Number(o.id)),
        })),
      };
    },

    // ---- Queries -----------------------------------------------------------

    async listPayments(f = {}) {
      const where = [];
      const params = [];
      const add = (sql, value) => {
        params.push(value);
        where.push(sql.replaceAll('?', `$${params.length}`));
      };
      if (f.search) {
        add(
          `(a.name ILIKE ? OR pm.reference ILIKE ? OR pm.note ILIKE ? OR pm.razorpay_payment_id ILIKE ?
            OR pm.purpose ILIKE ? OR p.name ILIKE ? OR ad.name ILIKE ? OR c.name ILIKE ?)`,
          likeParam(f.search),
        );
      }
      if (f.academyId) add('pm.academy_id = ?', f.academyId);
      if (f.method) add('pm.method = ?', f.method);
      if (f.status) add('pm.status = ?', f.status);
      const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
      const total = await db.query(
        `SELECT count(*)::int AS n,
                coalesce(sum(pm.amount_paise) FILTER (WHERE pm.status = 'paid'), 0)::bigint AS paid
           FROM payments pm JOIN academies a ON a.id = pm.academy_id
           LEFT JOIN packages p ON p.id = pm.package_id
           LEFT JOIN addons ad ON ad.id = pm.addon_id
           LEFT JOIN competitions c ON c.id = pm.competition_id
           ${whereSql}`,
        params,
      );
      const limit = f.limit ?? 1000;
      const rows = await db.query(
        `${PAYMENTS_SQL} ${whereSql}
          ORDER BY coalesce(pm.paid_at, pm.created_at) DESC, pm.id DESC
          LIMIT ${Number(limit)} OFFSET ${Number(f.offset ?? 0)}`,
        params,
      );
      return {
        rawRows: rows.rows,
        payments: rows.rows.map(paymentOut),
        total: total.rows[0].n,
        paidPaise: Number(total.rows[0].paid),
        razorpayReady: razorpay.isReady(),
      };
    },

    async listPaymentsPage(filters = {}, page = 1) {
      const safePage = Math.max(1, Number.parseInt(page, 10) || 1);
      const [result, last30] = await Promise.all([
        this.listPayments({ ...filters, limit: PAGE_SIZE, offset: (safePage - 1) * PAGE_SIZE }),
        this.moneyReceived(30),
      ]);
      return {
        payments: result.payments,
        total: result.total,
        page: safePage,
        pageSize: PAGE_SIZE,
        receivedLast30DaysPaise: last30,
        razorpayReady: result.razorpayReady,
      };
    },

    async moneyReceived(days) {
      const at = now();
      const { rows } = await db.query(
        `SELECT coalesce(sum(amount_paise), 0)::bigint AS paise FROM payments
          WHERE status = 'paid' AND paid_at >= $2::timestamptz - make_interval(days => $1)`,
        [days, at.toISOString()],
      );
      return Number(rows[0].paise);
    },

    async getPaymentDetail(id) {
      const payment = (
        await db.query(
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
      if (!payment) throw new AppError(404, 'NOT_FOUND', 'No such payment.');
      const [plan, credits] = await Promise.all([
        db.query(
          `SELECT s.starts_at, s.ends_at, s.months, p.name AS package_name
             FROM subscriptions s JOIN packages p ON p.id = s.package_id
            WHERE s.payment_id = $1
            ORDER BY s.starts_at DESC, s.id DESC LIMIT 1`,
          [id],
        ),
        db.query(
          `SELECT coalesce(sum(h.change), 0)::int AS added
             FROM credit_history h
            WHERE h.change > 0
              AND (h.payment_id = $1
                   OR h.subscription_id IN (SELECT id FROM subscriptions WHERE payment_id = $1))`,
          [id],
        ),
      ]);
      const planRow = plan.rows[0] ?? null;
      return {
        payment: {
          ...paymentOut(payment),
          receiptNo: receiptNumber(payment),
          recordedBy: payment.recorded_by_name ?? null,
          proofImage: payment.proof_image ?? null,
          updatedAt: payment.updated_at,
        },
        academy: {
          id: Number(payment.academy_id),
          name: payment.academy_name,
          ownerName: payment.academy_owner_name,
          phone: payment.academy_phone,
          email: payment.academy_email,
          address: payment.academy_address,
        },
        plan: planRow && {
          packageName: planRow.package_name,
          months: planRow.months,
          startsAt: planRow.starts_at,
          endsAt: planRow.ends_at,
        },
        creditsAdded: credits.rows[0].added,
      };
    },

    async getRevenue({ query: q = {}, academyId } = {}) {
      const r = revenueRange(q, now());
      const step = r.bucket === 'month' ? '1 month' : '1 day';
      const params = [r.from, r.to, r.bucket, step];
      let academySql = '';
      if (academyId) {
        params.push(academyId);
        academySql = `AND pm.academy_id = $${params.length}`;
      }
      const { rows } = await db.query(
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
      const points = rows.map((row) => ({ start: row.start, paise: Number(row.paise), count: row.n }));
      return {
        ...r,
        points,
        totalPaise: points.reduce((sum, p) => sum + p.paise, 0),
        count: points.reduce((sum, p) => sum + p.count, 0),
      };
    },
  };

  async function applyLimitChanges(client, c) {
    const academy = await lockAcademy(client, c.academyId);
    if (academy.status === 'pending_payment') {
      throw new AppError(409, 'NOT_STARTED', 'This academy has no plan yet. Mark its first payment as paid.');
    }
    const changed = [];
    const log = async (field, oldValue, newValue) => {
      const { rows } = await client.query(
        `INSERT INTO limit_overrides (academy_id, owner_id, field, old_value, new_value, reason, undoes_override_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
        [c.academyId, c.ownerId, field, oldValue, newValue, c.reason, c.undoes ?? null],
      );
      changed.push(field);
      return rows[0].id;
    };

    if (c.studentLimit !== undefined) {
      const studentsUsed = await countActiveStudents(client, c.academyId);
      if (c.studentLimit < studentsUsed) {
        throw new AppError(
          409,
          'STUDENTS_DONT_FIT',
          `${academy.name} already has ${studentsUsed} active students.`,
          'studentLimit',
        );
      }
      if (c.studentLimit !== academy.student_limit) {
        await client.query(`UPDATE academies SET student_limit = $2 WHERE id = $1`, [
          c.academyId,
          c.studentLimit,
        ]);
        await log('student_limit', String(academy.student_limit), String(c.studentLimit));
      }
    }

    const leftNow = academy.credits_total - academy.credits_used;
    if (c.creditsLeft !== undefined && c.creditsLeft !== leftNow) {
      const newTotal = academy.credits_used + c.creditsLeft;
      await client.query(`UPDATE academies SET credits_total = $2 WHERE id = $1`, [c.academyId, newTotal]);
      const overrideId = await log('credits_total', String(academy.credits_total), String(newTotal));
      await recordCreditChange(client, {
        academyId: c.academyId,
        change: c.creditsLeft - leftNow,
        reason: 'owner_change',
        limitOverrideId: overrideId,
        ownerId: c.ownerId,
        note: c.reason,
      });
    }

    if (c.planEndsAt !== undefined) {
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
                  status = CASE
                    WHEN status = 'expired' AND $2 > $3::timestamptz THEN 'active'
                    WHEN status = 'active' AND $2 <= $3::timestamptz THEN 'expired'
                    ELSE status
                  END
            WHERE id = $1`,
          [c.academyId, newEnd, (c.at ?? now()).toISOString()],
        );
        await client.query(
          `UPDATE subscriptions SET ends_at = greatest($2, starts_at + interval '1 minute')
            WHERE id = (SELECT id FROM subscriptions WHERE academy_id = $1 ORDER BY starts_at DESC, id DESC LIMIT 1)`,
          [c.academyId, newEnd],
        );
        await log('plan_ends_at', academy.plan_ends_at?.toISOString() ?? null, newEnd.toISOString());
      }
    }
    return changed;
  }
}
