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
import { levelName } from './question.rules.js';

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
  // Credits held by running assessments (app #17) aren't left to spend.
  const creditsUsed = Number(row.credits_used ?? 0) + Number(row.credits_held ?? 0);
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

// ---- Home activity (app ticket #7) -------------------------------------------

const num = (v) => (v === null || v === undefined ? null : Number(v));

/**
 * The lower part of Home, shaped for the app from the store's rows. Levels go
 * with their names (Pre-level is level 0, then Level 1 to 8), so the app never
 * words a level itself.
 * (models/academyHome.model.js). Every row is already the academy's own.
 */
export function homeActivity({ waiting, unpaid, lastTest, top, recent }, statusWords) {
  const first = lastTest[0];
  return {
    needsYou: {
      waitingApproval: waiting.map((s) => ({
        id: Number(s.id),
        name: s.name,
        level: Number(s.level),
        levelName: levelName(Number(s.level)),
      })),
      unpaidEntries: unpaid.map((c) => ({
        competitionId: Number(c.competition_id),
        competitionName: c.competition_name,
        entries: Number(c.entries),
        amountPaise: Number(c.entries) * Number(c.fee_per_student_paise),
      })),
    },
    lastTest: first
      ? {
          id: Number(first.id),
          name: first.name,
          sentAt: first.sent_at ? new Date(first.sent_at).toISOString() : null,
          levels: lastTest.map((r) => ({
            level: Number(r.level),
            levelName: levelName(Number(r.level)),
            took: Number(r.took),
            averageAccuracy: num(r.average_accuracy),
          })),
        }
      : null,
    topStudents: top.map((s) => ({
      level: Number(s.level),
      levelName: levelName(Number(s.level)),
      studentId: Number(s.id),
      name: s.name,
      averageAccuracy: num(s.average_accuracy),
      tests: Number(s.tests),
    })),
    recentAssessments: recent.map((t) => ({
      id: Number(t.id),
      name: t.name,
      status: t.status,
      statusWords: statusWords[t.status] ?? t.status,
      running: t.status === 'sent',
      assigned: Number(t.assigned),
      took: Number(t.took),
      averageScore: num(t.average_score),
    })),
  };
}
