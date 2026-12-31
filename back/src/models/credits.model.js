// AOS26: Assessment Credits (glossary). The ONLY code that changes an
// academy's credits: credits_total and credits_used on the academy, and
// credits_held on its running assessments. The sums that read them for a page
// are in services/credits.js.
//
//   grantCredits       a plan, an add-on or a package change adds (or takes) some
//   holdCredits        Send, and adding students after Send
//   giveBackHeld       a student who hasn't started leaves a running assessment
//   settleHeld         an assessment closes: used by those who started, the rest comes back
//   setCreditsLeft     the owner's Limit override
//   endPlanCredits     a new plan starts: the old plan's credits end
//
// Every change writes its credit history row in the same transaction, so the
// history can't be forgotten. Call these inside the caller's transaction, with
// the academy locked, so two changes count one after the other.

import { closeCredits, creditsShort } from '../services/academy.assessment.js';
import { creditsHeldSql, creditsLeftOf, creditsSpokenFor } from '../services/credits.js';
import { AppError } from '../utils/httpError.js';
import { recordCreditChange } from './creditHistory.model.js';

/** The academy's credits now: { credits_total, credits_used, credits_held }. */
export async function creditsOf(client, academyId) {
  const { rows } = await client.query(
    `SELECT a.credits_total, a.credits_used, ${creditsHeldSql('a')} AS credits_held
       FROM academies a WHERE a.id = $1`,
    [academyId],
  );
  return rows[0];
}

/**
 * Adds `change` credits (negative to take away) to the academy's pool and
 * writes the credit history row. entry is recordCreditChange's entry.
 */
export async function grantCredits(client, entry) {
  if (!entry.change) return;
  await client.query(`UPDATE academies SET credits_total = credits_total + $2 WHERE id = $1`, [
    entry.academyId,
    entry.change,
  ]);
  await recordCreditChange(client, entry);
}

/**
 * How much of `change` can be applied: a cut never takes away credits already
 * used, or held by a running assessment (D-84).
 */
export async function allowedChange(client, academyId, change) {
  const now = await creditsOf(client, academyId);
  return Math.max(creditsSpokenFor(now) - now.credits_total, change);
}

/**
 * Refuses (409 CREDITS_SHORT, with how many are missing) when the academy has
 * fewer credits left than `needed` (app #17, #20).
 */
export async function assertCreditsLeft(client, academyId, needed) {
  const short = creditsShort(needed, creditsLeftOf(await creditsOf(client, academyId)));
  if (short) {
    throw new AppError(409, 'CREDITS_SHORT', short.message, null, {
      needed: short.needed,
      have: short.have,
      missing: short.missing,
      offers: ['remove_students', 'buy_addon'],
    });
  }
}

/** Holds `count` credits on an assessment: 1 for each student it goes to. */
export async function holdCredits(client, { academyId, assessmentId, count }) {
  await client.query(
    `UPDATE assessments SET credits_held = credits_held + $3 WHERE id = $1 AND academy_id = $2`,
    [assessmentId, academyId, count],
  );
}

/**
 * Gives back the credit held for one student who hasn't started. Returns how
 * many came back: none when it belonged to a plan that has ended since
 * (`settled`, their attempt's credit_settled; endPlanCredits).
 */
export async function giveBackHeld(client, { academyId, assessmentId, settled }) {
  if (settled) return 0;
  const { rowCount } = await client.query(
    `UPDATE assessments SET credits_held = credits_held - 1
      WHERE id = $1 AND academy_id = $2 AND credits_held > 0`,
    [assessmentId, academyId],
  );
  return rowCount;
}

/** Turns `count` held credits of an assessment into used ones, with their history row. */
async function spendHeld(client, { academyId, assessmentId, count }) {
  if (!count) return;
  await client.query(`UPDATE academies SET credits_used = credits_used + $2 WHERE id = $1`, [
    academyId,
    count,
  ]);
  await recordCreditChange(client, { academyId, change: -count, reason: 'assessment', assessmentId });
}

/**
 * An assessment closes (app #19): students who never started give their
 * credit back, the rest are used. notStarted leaves out the ones whose credit
 * is settled already. Returns how many came back.
 */
export async function settleHeld(client, { academyId, assessmentId, held, notStarted }) {
  const { returned, used } = closeCredits({ held, notStarted });
  await spendHeld(client, { academyId, assessmentId, count: used });
  await client.query(`UPDATE assessments SET credits_held = 0 WHERE id = $1 AND academy_id = $2`, [
    assessmentId,
    academyId,
  ]);
  return returned;
}

/**
 * The owner sets the credits left by hand. "Left" is what the Academy app
 * shows, so held credits don't count as left. `logged(oldTotal, newTotal)`
 * writes the Limit override and returns its id. Nothing happens when it is
 * already that number.
 */
export async function setCreditsLeft(client, { academyId, creditsLeft, ownerId, note, logged }) {
  const now = await creditsOf(client, academyId);
  if (creditsLeft === creditsLeftOf(now)) return;
  const newTotal = creditsSpokenFor(now) + creditsLeft;
  await grantCredits(client, {
    academyId,
    change: newTotal - now.credits_total,
    reason: 'owner_change',
    limitOverrideId: await logged(now.credits_total, newTotal),
    ownerId,
    note,
  });
}

/**
 * A new plan starts, so the old plan's credits end (no rollover). Credits held
 * by running assessments were promised from the old plan and are charged to it
 * here, so the new plan starts with all its credits (D-85). What is left after
 * that ends: the same number the Academy app warned about. The pool is empty
 * afterwards, ready for grantCredits.
 */
export async function endPlanCredits(client, { academyId, paymentId }) {
  const { rows: running } = await client.query(
    `SELECT id, credits_held FROM assessments
      WHERE academy_id = $1 AND status = 'sent' AND credits_held > 0 ORDER BY id FOR UPDATE`,
    [academyId],
  );
  for (const t of running) {
    // Nobody gives credits back here: what they'd give back would end with the plan anyway.
    await settleHeld(client, { academyId, assessmentId: t.id, held: t.credits_held, notStarted: 0 });
    // Paid for: a student added from now on holds a credit of the new plan, they don't.
    await client.query(`UPDATE attempts SET credit_settled = true WHERE assessment_id = $1`, [t.id]);
  }
  await grantCredits(client, {
    academyId,
    change: -creditsLeftOf(await creditsOf(client, academyId)),
    reason: 'plan_ended',
    paymentId,
    note: 'Credits left from the old plan end when it is renewed.',
  });
  await client.query(`UPDATE academies SET credits_total = 0, credits_used = 0 WHERE id = $1`, [academyId]);
}
