// AOS26: what the Owner should look at before it becomes a problem (D-93):
// academies that have gone quiet, renewals kept and lost, academies not
// entered in a Competition yet, and questions most students get wrong.
// Everything here only reads.

import { query } from '../config/db.js';
import { planActiveSql, planExpiredSql } from '../services/academy.standing.js';
import { HANDED_IN_SQL } from '../services/assessment.attempt.js';
import { levelSatSql } from '../services/attempt.result.js';
import { creditsHeldSql } from '../services/credits.js';

/** No Assessment sent for this long, with a running plan, is quiet. */
export const QUIET_DAYS = 30;
/** An academy that never sent one is quiet sooner: it may not know how to start. */
export const NEVER_SENT_DAYS = 7;
/** Fewer tries than this say nothing about a question. */
export const MIN_TRIES = 5;

const QUIET_COLUMNS = `
  a.id, a.name, a.owner_name, a.email, a.status, a.plan_ends_at,
  a.credits_total, a.credits_used, ${creditsHeldSql('a')} AS credits_held,
  (SELECT max(t.sent_at) FROM assessments t
    WHERE t.academy_id = a.id AND t.status <> 'draft') AS last_test_at`;

export const insightStore = {
  /** Academies with a running plan that have stopped sending Assessments, or never started. */
  async quietAcademies() {
    const { rows } = await query(
      `SELECT * FROM (
         SELECT ${QUIET_COLUMNS},
                coalesce((SELECT min(sub.starts_at) FROM subscriptions sub WHERE sub.academy_id = a.id),
                         a.created_at) AS joined_at
           FROM academies a
          WHERE ${planActiveSql('a')} AND a.archived_at IS NULL AND a.login_paused_at IS NULL) x
        WHERE x.last_test_at < now() - make_interval(days => $1)
           OR (x.last_test_at IS NULL AND x.joined_at < now() - make_interval(days => $2))
        ORDER BY x.last_test_at NULLS FIRST, x.plan_ends_at, x.id`,
      [QUIET_DAYS, NEVER_SENT_DAYS],
    );
    return rows;
  },

  /** One academy as the quiet list shows it, or undefined. */
  async quietFacts(academyId) {
    return (await query(`SELECT ${QUIET_COLUMNS} FROM academies a WHERE a.id = $1`, [academyId])).rows[0];
  },

  /**
   * The last 3 months: academies that renewed and still have a running plan, and
   * academies whose plan ended and did not come back. One that renewed and then
   * let the new plan end counts as lost, not as both.
   */
  async renewalsKeptAndLost() {
    const { rows } = await query(
      `SELECT count(*) FILTER (WHERE ${planActiveSql('a')} AND EXISTS (
                SELECT 1 FROM payments p
                 WHERE p.academy_id = a.id AND p.purpose = 'renew' AND p.status = 'paid'
                   AND p.paid_at >= now() - interval '3 months'))::int AS kept,
              count(*) FILTER (WHERE ${planExpiredSql('a')}
                AND a.plan_ends_at >= now() - interval '3 months')::int AS lost
         FROM academies a`,
    );
    return rows[0];
  },

  /** Plans that end in the next `days` days, with what the same plan costs again today. */
  async plansEnding(days = 30) {
    const { rows } = await query(
      `SELECT a.id, latest.months, p.price_per_month_paise
         FROM academies a
         JOIN LATERAL (SELECT s.package_id, s.months FROM subscriptions s
                        WHERE s.academy_id = a.id ORDER BY s.starts_at DESC, s.id DESC LIMIT 1) latest ON true
         JOIN packages p ON p.id = coalesce(a.next_package_id, latest.package_id)
        WHERE ${planActiveSql('a')} AND a.plan_ends_at < now() + make_interval(days => $1)
        ORDER BY a.plan_ends_at, a.id`,
      [days],
    );
    return rows;
  },

  /** Academies that could still enter students in this Competition and have entered none. */
  async notEntered(competitionId) {
    const { rows } = await query(
      `SELECT * FROM (
         SELECT a.id, a.name, a.owner_name, a.phone, a.email,
                (SELECT count(*)::int FROM students s
                  WHERE s.academy_id = a.id AND s.status = 'active') AS students
           FROM academies a
          WHERE ${planActiveSql('a')} AND a.archived_at IS NULL AND a.login_paused_at IS NULL
            AND NOT EXISTS (SELECT 1 FROM registrations r
                             WHERE r.competition_id = $1 AND r.academy_id = a.id)) x
        WHERE x.students > 0
        ORDER BY x.students DESC, lower(x.name), x.id`,
      [competitionId],
    );
    return rows;
  },

  /**
   * The questions of a Level that at least half of the students got wrong or
   * Skipped, in Assessments and Competitions together. A question edited since
   * then starts again: only copies that still look the same are counted.
   */
  async questionsToCheck(level) {
    const { rows } = await query(
      `WITH tries AS (
         SELECT q.id, coalesce(an.is_correct, false) AS is_right, an.answer_given IS NULL AS skipped
           FROM questions q
           JOIN assessment_questions aq
             ON aq.copied_from_question_id = q.id AND aq.type = q.type AND aq.numbers = q.numbers
           JOIN attempts at ON at.assessment_id = aq.assessment_id AND at.status IN ${HANDED_IN_SQL}
           JOIN students s ON s.id = at.student_id AND ${levelSatSql('at', 's')} = aq.level
           LEFT JOIN answers an ON an.attempt_id = at.id AND an.assessment_question_id = aq.id
          WHERE q.level = $1 AND aq.level = $1
         UNION ALL
         SELECT q.id, coalesce(an.is_correct, false), an.answer_given IS NULL
           FROM questions q
           JOIN competition_papers cp
             ON cp.copied_from_question_id = q.id AND cp.type = q.type AND cp.numbers = q.numbers
           JOIN competition_attempts ca ON ca.registration_id = cp.registration_id AND ca.status <> 'started'
           LEFT JOIN competition_answers an
             ON an.competition_attempt_id = ca.id AND an.competition_paper_id = cp.id
          WHERE q.level = $1 AND cp.level = $1)
       SELECT q.id, q.level, q.type, q.numbers, q.answer::text AS answer, q.created_at,
              n.tried, n.not_right, n.skipped
         FROM (SELECT id, count(*)::int AS tried,
                      count(*) FILTER (WHERE NOT is_right)::int AS not_right,
                      count(*) FILTER (WHERE skipped)::int AS skipped
                 FROM tries GROUP BY id) n
         JOIN questions q ON q.id = n.id
        WHERE n.tried >= $2 AND n.not_right * 2 >= n.tried
        ORDER BY n.not_right::numeric / n.tried DESC, n.tried DESC, q.id
        LIMIT 20`,
      [level, MIN_TRIES],
    );
    return rows;
  },
};
