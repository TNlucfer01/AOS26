// AOS26: the credit history (migration 006). One row for every change to an
// academy's credit pool, with the balance after it.
//
// Rule: whatever changes credits_total or credits_used on an academy also
// calls recordCreditChange() with the same database client, in the same
// transaction, right AFTER its UPDATE. Then the history always matches the
// pool. Today only a plan start changes credits; top-ups, the owner's hand
// changes and students taking assessments will call it when they are built.

import { query } from '../config/db.js';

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
  /** An academy's credit changes, newest first (for the Limits and usage tab). */
  async listForAcademy(academyId) {
    const { rows } = await query(
      `SELECT h.id, h.change, h.reason, h.balance_after, h.note, h.created_at, h.limit_override_id,
              h.assessment_id, t.name AS assessment_name
         FROM credit_history h
         LEFT JOIN assessments t ON t.id = h.assessment_id
        WHERE h.academy_id = $1
        ORDER BY h.created_at DESC, h.id DESC`,
      [academyId],
    );
    return rows;
  },
};
