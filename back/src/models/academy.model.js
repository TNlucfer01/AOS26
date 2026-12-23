// AOS26: database access for academies (M04). The routes keep the rules;
// this file keeps the SQL. Tests swap these functions for pretend ones.

import { inTransaction, query } from '../config/db.js';
import { AppError } from '../utils/httpError.js';
import { onPaid, openPayment } from './payment.model.js';
import { findPackage, lockAcademy, startPlan } from './academyPlan.model.js';
import { can, lockAcademyFor, planStateSql } from '../services/academy.standing.js';
import { makeLogin, sendLogin } from '../services/login.service.js';
import { creditsHeldSql } from '../services/credits.js';
import { holdsSeatSql } from './student.model.js';

// One row per academy with what the Academies table shows:
// * status: worked out by the Academy standing module's SQL (D-26): "expired"
//   as soon as the plan end has passed, though the row itself still says "active"
// * students_used: the students who hold a seat (everyone but Archived ones, AD-21)
// * the package of its latest plan
const LIST_SQL = `
  SELECT a.id, a.name, a.owner_name, a.phone, a.whatsapp, a.email, a.address, a.description,
         a.logo_url IS NOT NULL AS has_logo, a.login_username, a.login_paused_at, a.login_paused_reason,
         a.archived_at, a.next_package_id, np.name AS next_package_name,
         ${planStateSql('a')} AS status,
         a.student_limit, a.credits_total, a.credits_used, ${creditsHeldSql('a')} AS credits_held,
         a.plan_ends_at, a.created_at,
         (SELECT count(*) FROM students s
           WHERE s.academy_id = a.id AND ${holdsSeatSql('s')}) AS students_used,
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
 * Only for an academy still waiting for its first payment. If a first
 * payment is waiting with a payment link (issue #74), that payment is the
 * one marked paid; the caller has cancelled its Razorpay link already.
 */
async function startFirstPlan(client, academyId, plan, login) {
  const academy = await lockAcademyFor(client, academyId, { action: 'recordFirstPayment', columns: ['a.*'] });
  // The first payment goes through the same Payment door as a renewal, and
  // the plan starts through the same Academy plan door (decision Q3).
  const paymentId =
    (await payWaitingFirst(client, academyId, plan)) ??
    (
      await openPayment(client, {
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
      })
    ).id;
  await startPlan(client, {
    academyId,
    pkg: {
      id: plan.packageId,
      student_limit: plan.studentLimit,
      credits_per_month: plan.creditsPerMonth,
      price_per_month_paise: plan.pricePerMonthPaise, // copied when sold (D-27)
    },
    months: plan.months,
    paymentId,
    totalPaise: plan.amountPaise,
    login,
  });
}

/**
 * Marks the academy's waiting first payment (one with a payment link) paid
 * by hand, with the package, months and total the owner picked now.
 * Returns its id, or undefined when none is waiting.
 */
async function payWaitingFirst(client, academyId, plan) {
  const { rows } = await client.query(
    `UPDATE payments
        SET status = 'paid', method = 'manual', razorpay_link_id = NULL, razorpay_link_url = NULL,
            amount_paise = $2, base_amount_paise = $3, gst_paise = $4, package_id = $5, months = $6,
            recorded_by_owner_id = $7, paid_by = $8, reference = $9, note = $10,
            paid_at = ($11::date)::timestamp AT TIME ZONE 'Asia/Kolkata', proof_image = $12,
            applied_at = now()
      WHERE id = (SELECT id FROM payments
                   WHERE academy_id = $1 AND purpose = 'new' AND status = 'pending'
                   ORDER BY id DESC LIMIT 1 FOR UPDATE)
      RETURNING id`,
    [
      academyId,
      plan.amountPaise,
      plan.baseAmountPaise ?? null,
      plan.gstPaise ?? null,
      plan.packageId,
      plan.months,
      plan.ownerId,
      plan.paidBy,
      plan.reference ?? null,
      plan.note ?? null,
      plan.paidOn,
      plan.proofImage ?? null,
    ],
  );
  return rows[0]?.id;
}

/**
 * First payment by payment link (issue #74): opens the waiting first
 * payment, inside its own transaction. One at a time per academy: cancel
 * the waiting one first to change it. Returns the payment id.
 */
async function openFirstPayment(academyId, plan) {
  return inTransaction(async (client) => {
    const academy = await lockAcademyFor(client, academyId, {
      action: 'recordFirstPayment',
      columns: ['a.*'],
    });
    const waiting = await client.query(
      `SELECT 1 FROM payments WHERE academy_id = $1 AND purpose = 'new' AND status = 'pending'`,
      [academyId],
    );
    if (waiting.rows[0]) {
      throw new AppError(
        409,
        'FIRST_PAYMENT_WAITING',
        'A payment link for the first payment is already waiting. Send it again from Payments, or cancel it first.',
      );
    }
    const { id } = await openPayment(client, {
      academyId,
      purpose: 'new',
      amountPaise: plan.amountPaise,
      baseAmountPaise: plan.baseAmountPaise ?? null,
      gstPaise: plan.gstPaise ?? null,
      packageId: plan.packageId,
      months: plan.months,
    });
    return id;
  });
}

/**
 * A first payment paid by payment link (Razorpay webhook): the plan starts
 * and the login is made and emailed to the academy, as when the owner marks
 * it paid. If the academy's plan already started some other way, nothing is
 * added and the payment is flagged for the owner.
 */
onPaid('new', async (client, payment) => {
  const academy = await lockAcademy(client, payment.academy_id);
  if (!can(academy, 'recordFirstPayment').ok) {
    return {
      needsLook: 'paid on Razorpay, but the academy had already started a plan. Check it in Razorpay.',
    };
  }
  const login = await makeLogin(academy.email);
  await startPlan(client, {
    academyId: academy.id,
    pkg: await findPackage(client, payment.package_id),
    months: payment.months,
    paymentId: payment.id,
    totalPaise: payment.amount_paise,
    login,
  });
  return {
    afterCommit: () =>
      sendLogin(
        {
          greeting: academy.owner_name,
          label: academy.name,
          email: academy.email,
          whatsapp: academy.whatsapp ?? academy.phone,
          academyId: Number(academy.id),
        },
        login,
        ['email'],
      ),
  };
});

export const academyStore = {
  openFirstPayment,

  /** The academy's first payment waiting with a payment link, if there is one. */
  async waitingFirstPayment(id) {
    const { rows } = await query(
      `SELECT * FROM payments WHERE academy_id = $1 AND purpose = 'new' AND status = 'pending'
        ORDER BY id DESC LIMIT 1`,
      [id],
    );
    return rows[0];
  },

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
                 ORDER BY archived_at IS NOT NULL, lower(name)`; // archived at the bottom (D-77)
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

  /**
   * A new password (reset or "send login details"). password_changed_at =
   * now() logs the Academy app out everywhere (app ticket #3), and the lock clears.
   */
  async setLogin(id, login) {
    const { rowCount } = await query(
      `UPDATE academies
          SET login_username = $2, password_hash = $3, password_changed_at = now(),
              failed_logins = 0, locked_until = NULL
        WHERE id = $1`,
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

  /** Archive (true) or unarchive (false). Only moves it in the list (D-77). */
  async setArchived(id, archived) {
    await query(
      `UPDATE academies SET archived_at = CASE WHEN $2::boolean THEN coalesce(archived_at, now()) END WHERE id = $1`,
      [id, archived],
    );
    return this.findById(id);
  },

  /** For pick lists (e.g. Record payment): every academy's id and name. */
  async names() {
    return (
      await query(
        `SELECT a.id, a.name, ${planStateSql('a')} AS status, a.plan_ends_at, a.login_paused_at
           FROM academies a ORDER BY lower(a.name)`,
      )
    ).rows;
  },
};
