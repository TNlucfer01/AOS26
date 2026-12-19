// AOS26: what the Academy app's Home shows at the top (app ticket #6, A-05).
//
// The server decides the standing and the words; the app only shows them
// (AD-4). Pure, with `now` passed in, so tests can use a fake clock.
//
// * Plan warning: from 7 days before the plan ends ("Your plan ends in 3
//   days, on 12 Jan 2027."), the same 7 days as the website's "Expiring
//   soon" filter and the reminder's days_7.
// * Expired: the end date, shown on a banner with Renew on every tab.

import { planState } from './academy.standing.js';

export const WARN_DAYS = 7;
const DAY_MS = 24 * 60 * 60 * 1000;

function onDay(date) {
  return new Date(date).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'Asia/Kolkata',
  });
}

/**
 * @param {object} row  academies row plus students_used
 * @returns the JSON for GET /api/academy/home
 */
export function homeSummary(row, now = new Date()) {
  const plan = planState(row, now); // active | expired (pending never logs in)
  const ends = row.plan_ends_at ? new Date(row.plan_ends_at) : null;
  const daysLeft = plan === 'active' && ends ? Math.max(0, Math.ceil((ends - now) / DAY_MS)) : 0;

  let planWarning = null;
  if (plan === 'active' && ends && daysLeft <= WARN_DAYS) {
    const when = daysLeft <= 1 ? 'tomorrow' : `in ${daysLeft} days`;
    planWarning = `Your plan ends ${when}, on ${onDay(ends)}. Renew to keep adding students and sending assessments.`;
  }
  const expiredMessage =
    plan === 'expired'
      ? `Your plan ended${ends ? ` on ${onDay(ends)}` : ''}. Renew to add students and send assessments again.`
      : null;

  const creditsTotal = Number(row.credits_total ?? 0);
  const creditsUsed = Number(row.credits_used ?? 0);
  return {
    academyName: row.name,
    standing: plan,
    studentsUsed: Number(row.students_used ?? 0),
    studentLimit: Number(row.student_limit ?? 0),
    creditsLeft: Math.max(0, creditsTotal - creditsUsed),
    creditsTotal,
    planEndsAt: ends ? ends.toISOString() : null,
    daysLeft,
    planWarning,
    expiredMessage,
  };
}
