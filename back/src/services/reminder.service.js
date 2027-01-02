// AOS26: automatic reminders (M07, FL-09).
//
// runReminders() looks at every academy with a plan and sends what is due:
//   usage_80 / usage_100  students or credits reach 80% / 100% of the limit
//   days_7 / days_3 / days_1  the plan ends in 7, 3 or 1 days
//   expired               the plan has ended (read-only at once, D-26)
// and to the Owner:
//   owner_morning         what needs them today, in the morning (owner.today.js, D-102)
// Each one goes once per plan: the message log's period_key holds the plan
// end date, and the database refuses a second row with the same key.
//
// Rules:
// * A reminder switched off on the Settings page is skipped.
// * A channel with no real provider set up (MAIL_PROVIDER=log,
//   WHATSAPP_PROVIDER=none) is skipped WITHOUT a log row. Why: the row would
//   block the real reminder once the provider is set up.
// * A failed reminder is tried again on the next check, up to 3 tries (D-34).
// * Each one also goes as a Phone alert (Academy app #187), with the same switch
//   and once per plan, but only from 9 am to 8 pm in India. One that is due at
//   night goes at a later check. A failed alert is not tried again.
//
// When does it run? See startReminderTimer() below and the "Check now"
// button on the Settings page.

import { config } from '../config/env.js';
import { daysUntil, dayWords, inDaysWords, indiaDay } from '../utils/indiaTime.js';
import { creditsSpokenFor } from './credits.js';
import { reminderStore } from '../models/reminder.model.js';
import { notificationStore } from '../models/notification.model.js';
import { isAlertTime, sendAcademyAlert } from './academyAlert.service.js';
import { everyMinute, sharedRun } from './clock.js';
import { isMorning, sendMorningEmail } from './owner.today.js';
import {
  IN_APP,
  sendMessage,
  rescueStuckMessages,
  resendMessage,
  channelReady,
} from './messaging.service.js';

const DAY_MS = 24 * 60 * 60 * 1000;

/** Which plan reminder is due now, or null. Only the latest step is sent. */
export function planTriggerDue(planEndsAt, now = new Date()) {
  const msLeft = new Date(planEndsAt).getTime() - now.getTime();
  if (msLeft <= 0) return 'expired';
  if (msLeft <= DAY_MS) return 'days_1';
  if (msLeft <= 3 * DAY_MS) return 'days_3';
  if (msLeft <= 7 * DAY_MS) return 'days_7';
  return null;
}

/** usage_100 at or over the limit, usage_80 from 80%, else null. A limit of 0 means not set. */
export function usageTriggerDue(used, limit) {
  if (!limit || limit <= 0) return null;
  if (used >= limit) return 'usage_100';
  if (used >= Math.ceil(limit * 0.8)) return 'usage_80';
  return null;
}

/**
 * The words for one reminder: { subject, text, template } for email and WhatsApp,
 * and `alert`, the text without greeting and sign-off, for a Phone alert.
 */
export function reminderMessage(trigger, academy, detail = {}, now = new Date()) {
  const ends = dayWords(academy.plan_ends_at);
  const letter = (alert) => ({ alert, text: `Hello ${academy.owner_name},\n\n${alert}\n\nMarkitech` });
  if (trigger.startsWith('usage_')) {
    const what = detail.kind === 'students' ? 'students' : 'credits';
    const full = trigger === 'usage_100';
    const held = detail.held ? ` (${detail.held} set aside for running tests)` : '';
    const usage = `${detail.used} of ${detail.limit} ${what}${held}`;
    return {
      subject: full
        ? `${academy.name} has used all its ${what}`
        : `${academy.name} has used 80% of its ${what}`,
      ...letter(
        `${academy.name} has used ${usage} on its Abacus Online plan. ` +
          (full
            ? `You can't add more until you upgrade or buy extras.`
            : `Upgrade or buy an add-on before you run out.`),
      ),
      template: { name: config.whatsapp.usageTemplate, params: [academy.owner_name, academy.name, usage] },
    };
  }
  // The days really left: a Reminder can go late, such as when a plan is shortened.
  const ending = trigger !== 'expired';
  const subject = ending
    ? `Your Abacus Online plan ends ${inDaysWords(daysUntil(academy.plan_ends_at, now))}`
    : 'Your Abacus Online plan has ended';
  const words = ending
    ? `${academy.name}'s Abacus Online plan ends on ${ends}. ` +
      'Please renew before then to keep adding students and running tests.'
    : `${academy.name}'s Abacus Online plan ended on ${ends}. ` +
      'Your data is safe, but you can only view it until you renew.';
  return {
    subject,
    ...letter(words),
    template: { name: config.whatsapp.reminderTemplate, params: [academy.owner_name, academy.name, ends] },
  };
}

/**
 * Checks every academy once and sends what is due, and the Owner's morning email.
 * Returns a summary: { sent, failed, retried, skippedChannels }.
 */
export async function runReminders(now = new Date()) {
  const summary = { sent: 0, failed: 0, retried: 0, skippedChannels: [] };
  const ready = ['email', 'whatsapp'].filter(channelReady);
  summary.skippedChannels = ['email', 'whatsapp'].filter((c) => !ready.includes(c));
  const alertTime = isAlertTime(now);

  const settings = new Map((await reminderStore.listSettings()).map((s) => [s.trigger, s]));
  const count = (r) => {
    if (r.status === 'sent') summary.sent += 1;
    if (r.status === 'failed') summary.failed += 1;
  };

  async function send(academy, trigger, periodKey, detail) {
    const setting = settings.get(trigger);
    if (!setting?.enabled) return;
    const words = reminderMessage(trigger, academy, detail, now);
    for (const channel of setting.channels.filter((c) => ready.includes(c))) {
      count(
        await sendMessage({
          channel,
          to: channel === 'email' ? academy.email : (academy.whatsapp ?? academy.phone),
          subject: words.subject,
          text: words.text,
          whatsappTemplate: words.template,
          trigger,
          academyId: Number(academy.id),
          periodKey,
        }),
      );
    }
    if (alertTime) {
      count(
        await sendAcademyAlert({
          trigger,
          academyId: Number(academy.id),
          subject: words.subject,
          text: words.alert,
          page: 'plan',
          periodKey,
        }),
      );
    }
  }

  for (const academy of await reminderStore.listForCheck()) {
    // The plan's last day: one reminder of each kind per plan.
    const key = indiaDay(academy.plan_ends_at);
    const planTrigger = planTriggerDue(academy.plan_ends_at, now);
    if (planTrigger) await send(academy, planTrigger, key);
    if (planTrigger === 'expired') continue; // no usage alerts on an ended plan
    const usage = [
      { kind: 'students', used: academy.student_count, limit: academy.student_limit },
      {
        kind: 'credits',
        used: creditsSpokenFor(academy),
        held: academy.credits_held,
        limit: academy.credits_total,
      },
    ];
    for (const u of usage) {
      const trigger = usageTriggerDue(u.used, u.limit);
      if (trigger) await send(academy, trigger, `${u.kind}:${key}`, u);
    }
  }

  // Needs the whole list first, so it is not one of the academies' above.
  if (settings.get('owner_morning')?.enabled && ready.includes('email') && isMorning(now)) {
    for (const r of await sendMorningEmail(sendMessage, now)) count(r);
  }

  // Try failed reminders again, up to 3 tries in all, also ones a restart cut off.
  await rescueStuckMessages();
  for (const id of await notificationStore.listToRetry([...ready, IN_APP])) {
    try {
      const r = await resendMessage(id);
      summary.retried += 1;
      count(r);
    } catch (err) {
      console.error(`Reminder ${id} retry failed:`, err.message);
    }
  }
  return summary;
}

/** The check, one run at a time: "Check now" during a check gets that check's summary. Never throws. */
export const runRemindersSafely = sharedRun(() =>
  runReminders().catch((err) => {
    console.error('Reminder check failed:', err.message);
    return { error: err.message };
  }),
);

/**
 * Checks once a minute after the server starts, then every hour.
 * Why hourly, not daily: Render's free plan puts the API to sleep when nobody
 * uses it, so a once-a-day timer could be asleep at its time. Each reminder
 * still goes only once. For a check even while asleep, an outside timer
 * can call POST /api/public/reminders/run with the CRON_SECRET.
 */
export function startReminderTimer() {
  if (!config.reminders.autoCheck) return;
  setTimeout(runRemindersSafely, 60 * 1000).unref();
  setInterval(runRemindersSafely, 60 * 60 * 1000).unref();
  everyMinute({ 'stuck messages': rescueStuckMessages });
}
