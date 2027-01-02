// AOS26: what waits for the Owner right now (D-102): the numbers behind "3 things need
// you" on the Dashboard and in the morning email. Everything here only reads, and each
// number counts what the page it opens shows.

import { query } from '../config/db.js';
import { planActiveSql } from '../services/academy.standing.js';
import { needsLookSql } from './payment.model.js';

/** The same as the Dashboard's card of messages that didn't arrive. */
export const FAILED_DAYS = 7;

export const ownerTodayStore = {
  /** { students_waiting, competitions: [{ id, name }], payments, plans_ending, messages_failed } */
  async facts() {
    const { rows } = await query(
      `SELECT
         -- An ended plan can't approve anyone, so its students don't wait for the Owner.
         (SELECT count(*)::int FROM students s JOIN academies a ON a.id = s.academy_id
           WHERE s.status = 'waiting_approval' AND ${planActiveSql('a')}) AS students_waiting,
         (SELECT coalesce(json_agg(json_build_object('id', c.id, 'name', c.name) ORDER BY c.exam_opens_at), '[]')
            FROM competitions c
           WHERE c.status = 'marked' AND c.results_release_at IS NULL) AS competitions,
         (SELECT count(*)::int FROM payments pm
           WHERE ${needsLookSql('pm')} AND pm.paid_at >= now() - interval '30 days') AS payments,
         (SELECT count(*)::int FROM academies a
           WHERE ${planActiveSql('a')} AND a.archived_at IS NULL
             AND a.plan_ends_at <= now() + interval '7 days') AS plans_ending,
         (SELECT count(*)::int FROM notification_logs n
           WHERE n.status = 'failed' AND n.created_at >= now() - make_interval(days => $1)) AS messages_failed`,
      [FAILED_DAYS],
    );
    return rows[0];
  },

  /** Who gets the morning email: every Owner login. */
  async owners() {
    return (await query('SELECT id, name, email FROM owners ORDER BY created_at, id')).rows;
  },
};
