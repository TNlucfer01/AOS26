// AOS26: the Settings page's automatic reminders (reminder_settings), and the
// academies the reminder check looks at.

import { query } from '../config/db.js';
import { creditsHeldSql } from '../services/credits.js';
import { REMINDER_WHEN, TRIGGER_WORDS, wordsFor } from '../services/words.js';
import { holdsSeatSql } from './student.model.js';

export const AUTO_TRIGGERS = [
  'usage_80',
  'usage_100',
  'days_7',
  'days_3',
  'days_1',
  'expired',
  'owner_morning',
];

export const reminderStore = {
  /** Every automatic reminder, in Settings page order. */
  async listSettings() {
    return (
      await query('SELECT trigger, enabled, channels, updated_at FROM reminder_settings ORDER BY sort_order')
    ).rows;
  },

  /** Switch one reminder on or off. Returns the row, or undefined. */
  async setEnabled(trigger, enabled) {
    return (
      await query(
        `UPDATE reminder_settings SET enabled = $2 WHERE trigger = $1
         RETURNING trigger, enabled, channels, updated_at`,
        [trigger, enabled],
      )
    ).rows[0];
  },

  /**
   * Academies that have (or had) a plan: what the reminder check needs.
   * Plans that ended more than 7 days ago are left out, so turning the check
   * on doesn't send "your plan has expired" for very old plans.
   */
  async listForCheck() {
    return (
      await query(
        `SELECT a.id, a.name, a.owner_name, a.email, a.phone, a.whatsapp, a.plan_ends_at,
                a.student_limit, a.credits_total, a.credits_used, ${creditsHeldSql('a')} AS credits_held,
                (SELECT count(*)::int FROM students s
                  WHERE s.academy_id = a.id AND ${holdsSeatSql('s')}) AS student_count
           FROM academies a
          WHERE a.status IN ('active', 'expired')
            AND a.plan_ends_at IS NOT NULL
            AND a.plan_ends_at >= now() - interval '7 days'
          ORDER BY a.id`,
      )
    ).rows;
  },
};

export function reminderOut(row) {
  return {
    trigger: row.trigger,
    name: wordsFor(TRIGGER_WORDS, row.trigger),
    when: REMINDER_WHEN[row.trigger] ?? null,
    enabled: row.enabled,
    channels: row.channels,
    updatedAt: row.updated_at,
  };
}
