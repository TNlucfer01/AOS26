// AOS26: Assessment Credits left, worked out in one place for the Academy app
// and the owner website, so both show the same number.
// Credits left = total - used - held. Held credits belong to assessments that
// are running (migration 018): they can't be spent on anything else.

/** row = { credits_total, credits_used, credits_held } from Postgres. */
export function creditsLeftOf(row) {
  const total = Number(row?.credits_total ?? 0);
  const used = Number(row?.credits_used ?? 0);
  const held = Number(row?.credits_held ?? 0);
  return Math.max(0, total - used - held);
}

/** SQL for the credits held by an academy's running assessments. `a` is the academies alias. */
export function creditsHeldSql(a) {
  return `(SELECT coalesce(sum(t.credits_held), 0)::int FROM assessments t
            WHERE t.academy_id = ${a}.id AND t.status = 'sent')`;
}
