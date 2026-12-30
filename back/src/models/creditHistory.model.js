// AOS26: the credit history (migration 006). One row for every change to an
// academy's credit pool, with the balance after it.
//
// Only the credits module (credits.model.js) calls recordCreditChange, with
// every change it makes, so the history always matches the pool.

import { query } from '../config/db.js';
import { listFilter } from '../utils/listFilter.js';

export const CREDIT_REASONS = ['plan_grant', 'plan_ended', 'top_up', 'owner_change', 'assessment'];

/**
 * Writes one credit history row inside the caller's transaction.
 * entry = { academyId, change, reason, subscriptionId?, paymentId?,
 *           limitOverrideId?, assessmentId?, attemptId?, ownerId?, note? }
 * The balance after is read from the academy, so call this after the UPDATE.
 */
export async function recordCreditChange(client, entry) {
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

export const creditHistoryStore = {
  /**
   * An academy's credit changes, newest first (for the Limits and usage tab).
   * f = { reason, from, to } filters the table (Figma D-35: filters on the
   * credit history). from/to are YYYY-MM-DD days in India time, both included.
   */
  async listForAcademy(academyId, f = {}) {
    const filter = listFilter();
    filter.is('h.academy_id', academyId);
    filter.is('h.reason', f.reason);
    if (f.from) filter.add(`(h.created_at AT TIME ZONE 'Asia/Kolkata')::date >= ?::date`, f.from);
    if (f.to) filter.add(`(h.created_at AT TIME ZONE 'Asia/Kolkata')::date <= ?::date`, f.to);
    const { rows } = await query(
      `SELECT h.id, h.change, h.reason, h.balance_after, h.note, h.created_at, h.limit_override_id,
              h.assessment_id, t.name AS assessment_name, p.purpose AS payment_purpose
         FROM credit_history h
         LEFT JOIN assessments t ON t.id = h.assessment_id
         LEFT JOIN payments p ON p.id = h.payment_id
        ${filter.where()}
        ORDER BY h.created_at DESC, h.id DESC`,
      filter.params,
    );
    return rows;
  },
};
