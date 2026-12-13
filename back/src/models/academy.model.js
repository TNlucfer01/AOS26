// AOS26: database access for academies (M04). The routes keep the rules;
// this file keeps the SQL. Tests swap these functions for pretend ones.

import { inTransaction, query } from '../config/db.js';
import { AppError } from '../utils/httpError.js';
import { openPayment } from './payment.model.js';
import { recordCreditChange } from './creditHistory.model.js';

// One row per academy with what the Academies table shows:
// * status: "expired" as soon as the plan end has passed (D-26), even before
//   any job has updated the row
// * students_used: students not archived (each one holds a seat)
// * the package of its latest plan
const LIST_SQL = `
  SELECT a.id, a.name, a.owner_name, a.phone, a.whatsapp, a.email, a.address, a.description,
         a.logo_url IS NOT NULL AS has_logo, a.login_username, a.login_paused_at, a.login_paused_reason,
         a.next_package_id, np.name AS next_package_name,
         CASE WHEN a.status = 'active' AND a.plan_ends_at <= now() THEN 'expired' ELSE a.status END AS status,
         a.student_limit, a.credits_total, a.credits_used, a.plan_ends_at, a.created_at,
         (SELECT count(*) FROM students s
           WHERE s.academy_id = a.id AND s.status <> 'archived') AS students_used,
         (SELECT count(*) FROM assessments t
           WHERE t.academy_id = a.id AND t.status <> 'draft') AS assessments_run,
         latest.package_id, p.name AS package_name, latest.months, latest.starts_at AS plan_started_at,
         (SELECT count(*) FROM payments pp
           WHERE pp.academy_id = a.id AND pp.status = 'pending') AS payments_pending
    FROM academies a
    LEFT JOIN LATERAL (
      SELECT s.package_id, s.months, s.starts_at FROM subscriptions s
       WHERE s.academy_id = a.id ORDER BY s.starts_at DESC, s.id DESC LIMIT 1
    ) latest ON true
    LEFT JOIN packages p ON p.id = latest.package_id
    LEFT JOIN packages np ON np.id = a.next_package_id`;

// Status filter on the Academies page -> SQL. "Expiring soon" = ends within 7 days.
const STATUS_FILTERS = {
  active: `status = 'active'`,
  expiring: `status = 'active' AND plan_ends_at <= now() + interval '7 days'`,
  expired: `status = 'expired'`,
  pending_payment: `status = 'pending_payment'`,
  paused: `login_paused_at IS NOT NULL`,
};
export const STATUS_FILTER_NAMES = Object.keys(STATUS_FILTERS);

// A unique index in the database -> the form field it is about.
const UNIQUE_FIELDS = {
  academies_phone_unique: ['phone', 'Another academy already uses this phone number.'],
  academies_email_unique: ['email', 'Another academy already uses this email.'],
  academies_login_username_key: ['email', "This email is already another academy's login."],
};

/** Turns a duplicate-key error from Postgres into a clear form error. */
function explainDuplicate(err) {
  const known = err.code === '23505' && UNIQUE_FIELDS[err.constraint];
  if (known) throw new AppError(409, 'DUPLICATE', known[1], known[0]);
  throw err;
}

/**
 * Starts an academy's first plan, inside the caller's transaction:
 * records the manual payment, the subscription (price copied, D-27) and the
 * credit pool, and turns the academy on with its login.
 * Only for an academy still waiting for its first payment.
 */
async function startFirstPlan(client, academyId, plan, login) {
  const credits = plan.creditsPerMonth * plan.months;
  const updated = await client.query(
    `UPDATE academies
        SET status = 'active', student_limit = $2, credits_total = $3, credits_used = 0,
            plan_ends_at = now() + make_interval(months => $4),
            login_username = $5, password_hash = $6
      WHERE id = $1 AND status = 'pending_payment'
      RETURNING plan_ends_at`,
    [academyId, plan.studentLimit, credits, plan.months, login.username, login.passwordHash],
  );
  if (!updated.rowCount) {
    throw new AppError(409, 'ALREADY_PAID', 'This academy has already paid for its first plan.');
  }
  // The first payment goes through the same Payment door as a renewal
  // (decision Q3). The plan itself is started right here, with the login.
  const { id: paymentId } = await openPayment(client, {
    academyId,
    purpose: 'new',
    amountPaise: plan.amountPaise,
    baseAmountPaise: plan.baseAmountPaise ?? null,
    gstPaise: plan.gstPaise ?? null,
    packageId: plan.packageId,
    months: plan.months,
    paid: {
      paidOn: plan.paidOn,
      paidBy: plan.paidBy,
      reference: plan.reference,
      note: plan.note,
      proofImage: plan.proofImage ?? null,
      ownerId: plan.ownerId,
    },
    settle: false,
  });
  const payment = { rows: [{ id: paymentId }] };
  const subscription = await client.query(
    `INSERT INTO subscriptions (academy_id, package_id, payment_id, months, price_per_month_paise,
                                total_paise, starts_at, ends_at, credits_granted)
     VALUES ($1, $2, $3, $4, $5, $6, now(), $7, $8)
     RETURNING id`,
    [
      academyId,
      plan.packageId,
      payment.rows[0].id,
      plan.months,
      plan.pricePerMonthPaise,
      plan.amountPaise,
      updated.rows[0].plan_ends_at,
      credits,
    ],
  );
  // The plan's credits go into the credit history (migration 006).
  if (credits > 0) {
    await recordCreditChange(client, {
      academyId,
      change: credits,
      reason: 'plan_grant',
      subscriptionId: subscription.rows[0].id,
      paymentId: payment.rows[0].id,
    });
  }
}

export const academyStore = {
  /** filters = { search?: string, status?: one of STATUS_FILTER_NAMES } */
  async list({ search, status } = {}) {
    const where = [];
    const params = [];
    if (search) {
      // Escape LIKE's own wildcards so "50%" means the text "50%".
      params.push(`%${search.replace(/[\\%_]/g, (c) => `\\${c}`)}%`);
      where.push(`(name ILIKE $1 OR owner_name ILIKE $1 OR phone ILIKE $1 OR email ILIKE $1)`);
    }
    if (status) where.push(STATUS_FILTERS[status]);
    const sql = `SELECT * FROM (${LIST_SQL}) x
                 ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
                 ORDER BY lower(name)`;
    return (await query(sql, params)).rows;
  },

  async findById(id) {
    // Only one academy's logo is read at a time: logos are small pictures
    // stored in the row, too heavy to send for the whole list.
    return (
      await query(
        `SELECT x.*, a.logo_url FROM (${LIST_SQL} WHERE a.id = $1) x JOIN academies a ON a.id = x.id`,
        [id],
      )
    ).rows[0];
  },

  /** Which of phone / email another academy already has. */
  async findTaken({ phone, email, exceptId = null }) {
    const { rows } = await query(
      `SELECT bool_or(phone = $1) AS phone, bool_or(lower(email) = $2 OR login_username = $2) AS email
         FROM academies
        WHERE (phone = $1 OR lower(email) = $2 OR login_username = $2)
          AND ($3::bigint IS NULL OR id <> $3)`,
      [phone, email, exceptId],
    );
    return { phone: Boolean(rows[0]?.phone), email: Boolean(rows[0]?.email) };
  },

  /**
   * Adds an academy. With `plan` and `login`, its first plan starts in the
   * same transaction; without, it waits for its first payment.
   */
  async create(profile, plan, login) {
    const id = await inTransaction(async (client) => {
      const { rows } = await client.query(
        `INSERT INTO academies (name, owner_name, phone, whatsapp, email, address, description, logo_url)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
        [
          profile.name,
          profile.ownerName,
          profile.phone,
          profile.whatsapp,
          profile.email,
          profile.address,
          profile.description,
          profile.logoUrl ?? null,
        ],
      );
      if (plan) await startFirstPlan(client, rows[0].id, plan, login);
      return rows[0].id;
    }).catch(explainDuplicate);
    return this.findById(id);
  },

  /** Changes the contact details. Returns undefined when there is no such academy. */
  async update(id, profile) {
    const { rowCount } = await query(
      `UPDATE academies
          SET name = $2, owner_name = $3, phone = $4, whatsapp = $5, email = $6,
              address = $7, description = $8,
              -- undefined = keep the logo; null = remove it
              logo_url = CASE WHEN $9 THEN $10 ELSE logo_url END
        WHERE id = $1`,
      [
        id,
        profile.name,
        profile.ownerName,
        profile.phone,
        profile.whatsapp,
        profile.email,
        profile.address,
        profile.description,
        profile.logoUrl !== undefined,
        profile.logoUrl ?? null,
      ],
    ).catch(explainDuplicate);
    return rowCount ? this.findById(id) : undefined;
  },

  /** For an academy added earlier as "not paid yet". */
  async recordFirstPayment(id, plan, login) {
    await inTransaction((client) => startFirstPlan(client, id, plan, login)).catch(explainDuplicate);
    return this.findById(id);
  },

  /** A new password (reset or "send login details"). */
  async setLogin(id, login) {
    const { rowCount } = await query(
      `UPDATE academies SET login_username = $2, password_hash = $3 WHERE id = $1`,
      [id, login.username, login.passwordHash],
    );
    return rowCount > 0;
  },

  /** Pause (reason given) or unpause (reason null) the academy's login. */
  async setPaused(id, reason) {
    await query(
      `UPDATE academies
          SET login_paused_at = CASE WHEN $2::text IS NULL THEN NULL ELSE now() END,
              login_paused_reason = $2
        WHERE id = $1`,
      [id, reason],
    );
    return this.findById(id);
  },

  /** For pick lists (e.g. Record payment): every academy's id and name. */
  async names() {
    return (await query(`SELECT id, name, status FROM academies ORDER BY lower(name)`)).rows;
  },
};
