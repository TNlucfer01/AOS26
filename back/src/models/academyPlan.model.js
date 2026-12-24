// AOS26: the Academy plan module. It is the ONLY code that changes an
// academy's plan: student_limit, plan_ends_at and its subscriptions. The
// credits a plan gives, ends or changes go through credits.model.js, which
// also writes the credit history (glossary: Assessment Credits).
//
// Rules kept here:
// - A plan start (first plan or renewal) ends the old plan's credits (no
//   rollover) and carries over the days left, so renewing early loses none.
// - Every function takes the caller's database client and runs inside its
//   transaction; the caller locks the academy with lockAcademy() first.

import { allowedChange, endPlanCredits, grantCredits } from './credits.model.js';
import { lockAcademyFor, planActiveSql } from '../services/academy.standing.js';
import { quoteChange } from '../services/plan.quote.js';
import { holdsSeatSql } from './student.model.js';

/** Days (rounded up) left on the academy's plan; 0 when it has ended. */
export async function daysLeft(client, academyId) {
  const { rows } = await client.query(
    `SELECT greatest(0, ceil(extract(epoch FROM (plan_ends_at - now())) / 86400))::int AS days
       FROM academies WHERE id = $1`,
    [academyId],
  );
  return rows[0]?.days ?? 0;
}

/** The package the academy is on now (its latest plan). */
export async function currentPackage(client, academyId) {
  const { rows } = await client.query(
    `SELECT p.*, s.id AS subscription_id, s.months
       FROM subscriptions s JOIN packages p ON p.id = s.package_id
      WHERE s.academy_id = $1
      ORDER BY s.starts_at DESC, s.id DESC LIMIT 1`,
    [academyId],
  );
  return rows[0];
}

/** How many students hold a seat: everyone but Archived students (AD-21). */
export async function studentsUsed(client, academyId) {
  const { rows } = await client.query(
    `SELECT count(*)::int AS used FROM students s WHERE s.academy_id = $1 AND ${holdsSeatSql('s')}`,
    [academyId],
  );
  return rows[0].used;
}

/**
 * True when the academy's students don't fit `pkg`'s student limit. Run
 * it with the academy locked, so no student is added in between.
 */
export async function studentsDontFit(client, academyId, pkg) {
  return (await studentsUsed(client, academyId)) > pkg.student_limit;
}

/** The whole academy row, locked FOR UPDATE (plan changes rewrite most of it). */
export async function lockAcademy(client, academyId) {
  return lockAcademyFor(client, academyId, { columns: ['a.*'] });
}

export async function findPackage(client, id) {
  return (await client.query(`SELECT * FROM packages WHERE id = $1`, [id])).rows[0];
}

/**
 * Starts a plan on a package for some months: the first plan or a renewal.
 * Credits left from the old plan end with it (no rollover); days left on it
 * are added at the end. s = { academyId, pkg, months, paymentId,
 * totalPaise, login?: { username, passwordHash } } (login only for a first
 * plan). Returns the new plan's end time.
 */
export async function startPlan(client, s) {
  const academy = (await client.query(`SELECT * FROM academies WHERE id = $1`, [s.academyId])).rows[0];
  await endPlanCredits(client, { academyId: academy.id, paymentId: s.paymentId });
  const days = await daysLeft(client, academy.id);
  await client.query(
    `UPDATE subscriptions SET status = 'ended' WHERE academy_id = $1 AND status = 'active'`,
    [academy.id],
  );
  const updated = await client.query(
    `UPDATE academies
        SET status = 'active', student_limit = $2,
            plan_ends_at = now() + make_interval(months => $3, days => $4),
            next_package_id = NULL,
            login_username = coalesce($5, login_username), password_hash = coalesce($6, password_hash),
            -- A new password logs the Academy app out everywhere (app ticket #3).
            password_changed_at = CASE WHEN $6::text IS NULL THEN password_changed_at ELSE now() END
      WHERE id = $1
      RETURNING plan_ends_at`,
    [
      academy.id,
      s.pkg.student_limit,
      s.months,
      days,
      s.login?.username ?? null,
      s.login?.passwordHash ?? null,
    ],
  );
  const credits = s.pkg.credits_per_month * s.months;
  const sub = await client.query(
    `INSERT INTO subscriptions (academy_id, package_id, payment_id, months, price_per_month_paise,
                                total_paise, starts_at, ends_at, credits_granted)
     VALUES ($1, $2, $3, $4, $5, $6, now(), $7, $8) RETURNING id`,
    [
      academy.id,
      s.pkg.id,
      s.paymentId,
      s.months,
      s.pkg.price_per_month_paise,
      s.totalPaise,
      updated.rows[0].plan_ends_at,
      credits,
    ],
  );
  await grantCredits(client, {
    academyId: academy.id,
    change: credits,
    reason: 'plan_grant',
    subscriptionId: sub.rows[0].id,
    paymentId: s.paymentId,
  });
  return updated.rows[0].plan_ends_at;
}

/** Renewal paid: a new plan starts today on the paid package. */
export async function renewPlan(client, payment) {
  await lockAcademy(client, payment.academy_id);
  await startPlan(client, {
    academyId: payment.academy_id,
    pkg: await findPackage(client, payment.package_id),
    months: payment.months,
    paymentId: payment.id,
    totalPaise: payment.amount_paise,
  });
}

/** Change package straight away: new limits now, the end date stays. */
export async function changePackage(client, payment) {
  const academy = await lockAcademy(client, payment.academy_id);
  const from = await currentPackage(client, academy.id);
  const to = await findPackage(client, payment.package_id);
  const days = await daysLeft(client, academy.id);
  const creditsDelta =
    payment.credits_delta ?? quoteChange({ fromPackage: from, toPackage: to, days }).credits;
  const creditChange = await allowedChange(client, academy.id, creditsDelta);
  await client.query(`UPDATE academies SET student_limit = $2, next_package_id = NULL WHERE id = $1`, [
    academy.id,
    to.student_limit,
  ]);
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
  await grantCredits(client, {
    academyId: academy.id,
    change: creditChange,
    reason: 'plan_grant',
    subscriptionId: sub.rows[0].id,
    paymentId: payment.id,
    note: `Changed from ${from.name} to ${to.name} with ${days} day${days === 1 ? '' : 's'} left.`,
  });
}

/** Add-on: extra students and/or credits until the plan ends. */
export async function addOn(client, payment) {
  const academy = await lockAcademy(client, payment.academy_id);
  const addon = (await client.query(`SELECT * FROM addons WHERE id = $1`, [payment.addon_id])).rows[0];
  await client.query(`UPDATE academies SET student_limit = student_limit + $2 WHERE id = $1`, [
    academy.id,
    addon.extra_students,
  ]);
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
  await grantCredits(client, {
    academyId: academy.id,
    change: addon.extra_credits,
    reason: 'top_up',
    paymentId: payment.id,
    note: addon.name,
  });
}

/** True when the academy's plan has ended (or never started): the Academy standing rule. */
export async function planEnded(client, academyId) {
  const { rows } = await client.query(
    `SELECT NOT ${planActiveSql('a')} AS ended FROM academies a WHERE a.id = $1`,
    [academyId],
  );
  return rows[0]?.ended ?? true;
}
