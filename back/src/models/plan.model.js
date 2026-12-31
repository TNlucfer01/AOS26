// AOS26: plan payments and the owner's limit changes (M04/M06). What a
// renewal, package change or add-on does to the academy lives in the
// Academy plan module (academyPlan.model.js); this file reads payments,
// opens plan payments and records the owner's limit changes (with undo).
//
// Payments themselves are opened, paid and settled by the Payment module
// (payment.model.js). This file tells it what a plan payment buys: the
// settlers registered with onPaid() at the bottom of the "applying" part.

import { inTransaction, query } from '../config/db.js';
import { AppError } from '../utils/httpError.js';
import { listFilter } from '../utils/listFilter.js';
import { orderBySql, textColumn } from '../utils/sort.js';
import {
  addOn,
  changePackage,
  currentPackage,
  daysLeft,
  lockAcademy,
  planEnded,
  renewPlan,
  studentsDontFit,
  studentsUsed,
} from './academyPlan.model.js';
import { creditsOf, setCreditsLeft } from './credits.model.js';
import { creditsSpokenFor } from '../services/credits.js';
import { undoneValue } from '../services/limitUndo.js';
import { needsLookSql, onPaid, openPayment } from './payment.model.js';

/**
 * A renewal on another package needs the students to fit it, like a package
 * change (it can be paid days later); on the same package it always goes through.
 */
onPaid('renew', async (client, payment) => {
  await lockAcademy(client, payment.academy_id);
  const now = await currentPackage(client, payment.academy_id);
  const moves = now && Number(now.id) !== Number(payment.package_id);
  if (moves && (await studentsDontFit(client, payment))) {
    return {
      needsLook:
        'Paid after more students were added than the new package allows, so the plan was not renewed.',
    };
  }
  await renewPlan(client, payment);
});
/**
 * A package change is settled only while the plan runs and the students
 * still fit the new package; otherwise the payment is flagged for a look
 * and nothing changes. (A waiting payment can be paid days later.)
 */
async function settlePackageChange(client, payment) {
  await lockAcademy(client, payment.academy_id);
  if (await planEnded(client, payment.academy_id)) {
    return { needsLook: 'Paid after the plan ended, so the package was not changed.' };
  }
  if (await studentsDontFit(client, payment)) {
    return {
      needsLook:
        'Paid after more students were added than the new package allows, so the package was not changed.',
    };
  }
  await changePackage(client, payment);
}
onPaid('upgrade', settlePackageChange);
onPaid('downgrade', settlePackageChange);
onPaid('addon', async (client, payment) => {
  if (await planEnded(client, payment.academy_id)) {
    return { needsLook: 'Paid after the plan ended, so the add-on was not added.' };
  }
  await addOn(client, payment);
});

// ---- reading -------------------------------------------------------------

const PAYMENTS_SQL = `
  SELECT pm.*, a.name AS academy_name, p.name AS package_name, ad.name AS addon_name,
         c.name AS competition_name
    FROM payments pm
    JOIN academies a ON a.id = pm.academy_id
    LEFT JOIN packages p ON p.id = pm.package_id
    LEFT JOIN addons ad ON ad.id = pm.addon_id
    LEFT JOIN competitions c ON c.id = pm.competition_id`;

// Each limit change with what the academy got after it: a new plan (first plan
// or renewal), or any plan row at all (a Package change makes one too).
const OVERRIDES_SQL = `
  SELECT o.*,
         EXISTS (SELECT 1 FROM subscriptions s LEFT JOIN payments pm ON pm.id = s.payment_id
                  WHERE s.academy_id = o.academy_id AND s.starts_at > o.created_at
                    AND coalesce(pm.purpose, 'renew') NOT IN ('upgrade', 'downgrade')) AS plan_since,
         EXISTS (SELECT 1 FROM subscriptions s
                  WHERE s.academy_id = o.academy_id AND s.starts_at > o.created_at) AS package_since
    FROM limit_overrides o
   WHERE o.academy_id = $1
   ORDER BY o.created_at DESC, o.id DESC`;

const PURPOSE_GROUPS = {
  packages: ['new', 'renew', 'upgrade', 'downgrade'],
  addons: ['addon'],
  competition_fee: ['competition_fee'],
};

const PAYMENT_SEARCH = [
  'a.name',
  'pm.reference',
  'pm.note',
  'pm.razorpay_payment_id',
  'pm.purpose',
  'p.name',
  'ad.name',
];

// Columns of the Payments table that sort (keys match the website's columns).
const PAYMENT_SORT = {
  date: 'coalesce(pm.paid_at, pm.created_at)',
  academy: textColumn('lower(a.name)'),
  purpose: textColumn('pm.purpose'),
  amount: 'pm.amount_paise',
  method: textColumn('pm.method'),
  status: textColumn('pm.status'),
  reference: textColumn('coalesce(pm.razorpay_payment_id, pm.reference, pm.note)'),
};

/**
 * Changes an academy's limits, inside the caller's transaction, with the
 * academy locked. c = { studentLimit?, creditsLeft?, planEndsAt?, reason, ownerId, undoes? }
 * Each changed field gets its own row in limit_overrides; a credit change also
 * gets a credit history row. Returns the fields that changed.
 */
async function applyLimits(client, academy, c) {
  const academyId = academy.id;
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
    await client.query(`UPDATE academies SET student_limit = $2 WHERE id = $1`, [academyId, c.studentLimit]);
    await log('student_limit', String(academy.student_limit), String(c.studentLimit));
  }

  if (c.creditsLeft !== undefined) {
    await setCreditsLeft(client, {
      academyId,
      creditsLeft: c.creditsLeft,
      ownerId: c.ownerId,
      note: c.reason,
      logged: (from, to) => log('credits_total', String(from), String(to)),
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
   * f = { search, academyId, method, status, purpose, sort, limit, offset }. Every
   * payment, unless a limit is asked for; `total` counts them all either way.
   */
  async listPayments(f = {}) {
    const filter = listFilter();
    filter.search(f.search, PAYMENT_SEARCH);
    filter.is('pm.academy_id', f.academyId);
    filter.is('pm.method', f.method);
    // Saved as manual until it gets a link, so only a paid one was paid by hand.
    if (f.method === 'manual') filter.add(`pm.status = 'paid'`);
    if (f.status === 'needs_look') filter.add(needsLookSql('pm'));
    else filter.is('pm.status', f.status);
    if (PURPOSE_GROUPS[f.purpose]) filter.add('pm.purpose = ANY(?::text[])', PURPOSE_GROUPS[f.purpose]);
    const total = await query(
      `SELECT count(*)::int AS n,
              coalesce(sum(pm.amount_paise) FILTER (WHERE pm.status = 'paid'), 0)::bigint AS paid
         FROM payments pm JOIN academies a ON a.id = pm.academy_id
         LEFT JOIN packages p ON p.id = pm.package_id LEFT JOIN addons ad ON ad.id = pm.addon_id
         ${filter.where()}`,
      filter.params,
    );
    const rows = await query(
      `${PAYMENTS_SQL} ${filter.where()}
        ORDER BY ${orderBySql(f.sort, PAYMENT_SORT, 'coalesce(pm.paid_at, pm.created_at) DESC, pm.id DESC', 'pm.id DESC')}
        LIMIT ${f.limit ?? 'ALL'} OFFSET ${Number(f.offset ?? 0)}`,
      filter.params,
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
    const params = [r.from, r.to, r.bucket, step, PURPOSE_GROUPS.packages, PURPOSE_GROUPS.addons];
    let academySql = '';
    if (r.academyId) {
      params.push(r.academyId);
      academySql = `AND pm.academy_id = $${params.length}`;
    }
    const { rows } = await query(
      `WITH buckets AS (
         SELECT generate_series(date_trunc($3, $1::date), date_trunc($3, $2::date), $4::interval)::date AS start
       ),
       filtered AS (
         SELECT date_trunc($3, (pm.paid_at AT TIME ZONE 'Asia/Kolkata'))::date AS start,
                pm.amount_paise, pm.purpose
           FROM payments pm
          WHERE pm.status = 'paid'
            AND (pm.paid_at AT TIME ZONE 'Asia/Kolkata')::date BETWEEN $1::date AND $2::date
            ${academySql}
       ),
       paid AS (
         SELECT start, sum(amount_paise)::bigint AS paise, count(*)::int AS n
           FROM filtered
          GROUP BY 1
       ),
       totals AS (
         SELECT coalesce(sum(amount_paise) FILTER (WHERE purpose = ANY($5::text[])), 0)::bigint AS packages_paise,
                coalesce(sum(amount_paise) FILTER (WHERE purpose = ANY($6::text[])), 0)::bigint AS addons_paise
           FROM filtered
       )
       SELECT to_char(b.start, 'YYYY-MM-DD') AS start, coalesce(p.paise, 0)::bigint AS paise,
              coalesce(p.n, 0)::int AS n, t.packages_paise, t.addons_paise
         FROM buckets b
         CROSS JOIN totals t
         LEFT JOIN paid p ON p.start = b.start
        ORDER BY b.start`,
      params,
    );
    return {
      points: rows.map((row) => ({ start: row.start, paise: Number(row.paise), count: row.n })),
      packagesPaise: Number(rows[0]?.packages_paise ?? 0),
      addonsPaise: Number(rows[0]?.addons_paise ?? 0),
    };
  },

  /** The owner's limit changes for an academy, newest first. */
  async listOverrides(academyId) {
    return (await query(OVERRIDES_SQL, [academyId])).rows;
  },

  // ---- writing -----------------------------------------------------------

  /**
   * A new payment for a renewal, a change of package or an add-on.
   * p = { academyId, purpose, packageId?, months?, addonId?, amountPaise, ownerId,
   *       paid?: { paidOn, paidBy, reference, note } }
   * With `paid`, it is marked paid by hand and settled at once; without,
   * it waits (status pending) to be marked paid or paid through Razorpay.
   */
  /**
   * Opens a plan payment with the academy locked. p.mustFit = { pkg, fail }
   * checks the students fit pkg first (a package change): fail(used) gives
   * the error to throw when they don't.
   */
  async createPayment(p) {
    return inTransaction(async (client) => {
      await lockAcademy(client, p.academyId);
      if (p.mustFit) {
        const used = await studentsUsed(client, p.academyId);
        if (used > p.mustFit.pkg.student_limit) throw p.mustFit.fail(used);
      }
      const paid = p.paid ? { ...p.paid, ownerId: p.ownerId } : undefined;
      const { id } = await openPayment(client, { ...p, paid });
      return id;
    });
  },

  /** "Change package at next renewal" (or null to clear it). */
  async setNextPackage(academyId, packageId) {
    await query(`UPDATE academies SET next_package_id = $2 WHERE id = $1`, [academyId, packageId]);
  },

  /** The owner changes limits by hand, with a reason (D-1). c: see applyLimits. */
  async changeLimits(academyId, c) {
    return inTransaction(async (client) => applyLimits(client, await lockAcademy(client, academyId), c));
  },

  /**
   * Undo one limit change, as a new change: services/limitUndo.js says what the
   * limit goes back to. The academy is locked first, so of two quick clicks the
   * second one sees it is undone, and a payment settling now is counted.
   */
  async undoOverride(academyId, overrideId, ownerId) {
    await inTransaction(async (client) => {
      const academy = await lockAcademy(client, academyId);
      const overrides = (await client.query(OVERRIDES_SQL, [academyId])).rows;
      const o = overrides.find((row) => Number(row.id) === Number(overrideId));
      if (!o) throw new AppError(404, 'NOT_FOUND', 'No such change.');
      const credits = await creditsOf(client, academyId);
      const spokenFor = creditsSpokenFor(credits);
      const value = undoneValue(o, {
        overrides,
        studentLimit: academy.student_limit,
        studentsUsed: await studentsUsed(client, academyId),
        creditsTotal: credits.credits_total,
        creditsSpokenFor: spokenFor,
      });

      const change = { reason: `Undo: ${o.reason}`.slice(0, 300), ownerId, undoes: o.id };
      if (o.field === 'student_limit') change.studentLimit = value;
      if (o.field === 'credits_total') change.creditsLeft = value - spokenFor;
      if (o.field === 'plan_ends_at') change.planEndsAt = value;
      await applyLimits(client, academy, change);
      await client.query(`UPDATE limit_overrides SET undone_at = now() WHERE id = $1`, [o.id]);
    });
  },
};
