// AOS26: numbers for the owner's Dashboard (M03).

import { query } from '../config/db.js';
import { planActiveSql, planExpiredSql } from '../services/academy.standing.js';
import { needsLookSql } from './payment.model.js';
import { holdsSeatSql } from './student.model.js';

export const dashboardStore = {
  async summary() {
    const { rows } = await query(
      `SELECT
         (SELECT count(*)::int FROM academies a WHERE ${planActiveSql('a')}) AS active_academies,
         (SELECT count(*)::int FROM academies a WHERE ${planExpiredSql('a')}) AS expired_academies,
         (SELECT count(*)::int FROM academies WHERE status = 'pending_payment') AS waiting_first_payment,
         (SELECT count(*)::int FROM students s WHERE ${holdsSeatSql('s')}) AS students,
         (SELECT count(*)::int FROM payments WHERE status = 'pending') AS payments_pending,
         (SELECT count(*)::int FROM payments pm
           WHERE ${needsLookSql('pm')} AND pm.paid_at >= now() - interval '30 days') AS payments_need_look,
         -- money received since the 1st of this month, India time
         (SELECT coalesce(sum(amount_paise), 0)::bigint FROM payments
           WHERE status = 'paid'
             AND paid_at >= date_trunc('month', now() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata')
           AS money_this_month_paise`,
    );
    return rows[0];
  },

  /**
   * Academies that need renewing: the plan ends within `days` days, or has
   * already ended. Soonest first.
   */
  async renewalsDue(days = 14) {
    return (
      await query(
        `SELECT a.id, a.name, a.status, a.plan_ends_at, a.login_paused_at, a.phone, a.whatsapp,
                p.name AS package_name,
                EXISTS (SELECT 1 FROM payments pm WHERE pm.academy_id = a.id AND pm.status = 'pending'
                          AND pm.purpose IN ('renew', 'upgrade', 'downgrade')) AS renewal_waiting
           FROM academies a
           LEFT JOIN LATERAL (
             SELECT s.package_id FROM subscriptions s WHERE s.academy_id = a.id
              ORDER BY s.starts_at DESC, s.id DESC LIMIT 1) latest ON true
           LEFT JOIN packages p ON p.id = latest.package_id
          WHERE a.status IN ('active', 'expired') AND a.plan_ends_at < now() + make_interval(days => $1)
          ORDER BY a.plan_ends_at`,
        [days],
      )
    ).rows;
  },
};
