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
import { orderBySql, textColumn } from '../utils/sort.js';
import {
  addOn,
  changeCredits,
  changePackage,
  currentPackage,
  daysLeft,
  lockAcademy,
  findPackage,
  planEnded,
  renewPlan,
  studentsDontFit,
  studentsUsed,
} from './academyPlan.model.js';
import { onPaid, openPayment } from './payment.model.js';
import { creditsHeldSql, creditsLeftOf } from '../services/credits.js';

onPaid('renew', renewPlan);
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
  if (await studentsDontFit(client, payment.academy_id, await findPackage(client, payment.package_id))) {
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

function likeParam(text) {
  return `%${text.replace(/[\\%_]/g, (ch) => `\\${ch}`)}%`;
}

const PURPOSE_GROUPS = {
  packages: ['new', 'renew', 'upgrade', 'downgrade'],
  addons: ['addon'],
  competition_fee: ['competition_fee'],
};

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
   * f = { search, academyId, method, status, purpose, sort, limit, offset }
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
    if (f.purpose && PURPOSE_GROUPS[f.purpose]) {
      add('pm.purpose = ANY(?::text[])', PURPOSE_GROUPS[f.purpose]);
    }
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
        ORDER BY ${orderBySql(f.sort, PAYMENT_SORT, 'coalesce(pm.paid_at, pm.created_at) DESC, pm.id DESC', 'pm.id DESC')}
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

      // Credits left as the Academy app shows them: held credits of running
      // assessments don't count as left (services/credits.js).
      const held = (
        await client.query(`SELECT ${creditsHeldSql('a')} AS n FROM academies a WHERE a.id = $1`, [academyId])
      ).rows[0].n;
      const leftNow = creditsLeftOf({ ...academy, credits_held: held });
      if (c.creditsLeft !== undefined && c.creditsLeft !== leftNow) {
        const newTotal = academy.credits_used + held + c.creditsLeft;
        const overrideId = await log('credits_total', String(academy.credits_total), String(newTotal));
        await changeCredits(client, {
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
    const academy = (
      await query(`SELECT a.*, ${creditsHeldSql('a')} AS credits_held FROM academies a WHERE a.id = $1`, [
        academyId,
      ])
    ).rows[0];
    const reason = `Undo: ${o.reason}`.slice(0, 300);
    const change = { reason, ownerId, undoes: o.id };
    if (o.field === 'student_limit') change.studentLimit = Number(o.old_value);
    if (o.field === 'credits_total') {
      // Back to the old total: credits left counts held ones as not left (services/credits.js).
      const left = Number(o.old_value) - academy.credits_used - Number(academy.credits_held);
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
