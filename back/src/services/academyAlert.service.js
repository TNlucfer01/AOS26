// AOS26: Phone alerts to an academy (Academy app #184). An alert is a bonus: the
// news itself is always in the app. So nothing here ever throws, and an alert that
// can't go never stops the Reminder, release or registration opening it is about.
//
// No row in the message log while no phone can get the alert (no Firebase key, no
// phone, login paused): the row would block it once a phone can.

import { academyPhoneStore } from '../models/academyPhone.model.js';
import { dateToIstDayHour } from '../utils/indiaTime.js';
import { channelReady, PHONE_ALERT, sendMessage } from './messaging.service.js';

/** 9 am to 8 pm in India: when alerts that Markitech doesn't time itself may go. */
export function isAlertTime(now) {
  const { hour } = dateToIstDayHour(now);
  return hour >= 9 && hour < 20;
}

/**
 * Sends one alert to every phone of the academy, with one row in the message log.
 * m = { trigger, academyId, subject, text, page, competitionId?, assessmentId?, periodKey? }
 *   page       what pressing it opens: 'home', 'plan', 'competition', 'competition_results' or 'assessment'
 *   competitionId, assessmentId  which one it is about
 *   periodKey  sent only once per key
 * Returns { channel, to, status: 'sent' | 'failed' | 'skipped', error? }.
 */
export async function sendAcademyAlert({ page, competitionId, assessmentId, ...message }) {
  const notSent = (status, error) => ({ channel: PHONE_ALERT, to: null, status, error });
  try {
    if (!channelReady(PHONE_ALERT)) return notSent('skipped', "phone alerts aren't set up yet.");
    const tokens = await academyPhoneStore.tokens(message.academyId);
    if (tokens.length === 0) return notSent('skipped', 'no phone gets its alerts yet.');
    return await sendMessage({
      ...message,
      competitionId,
      assessmentId,
      channel: PHONE_ALERT,
      to: 'Academy app',
      tokens,
      data: {
        page,
        ...(competitionId && { competitionId: String(competitionId) }),
        ...(assessmentId && { assessmentId: String(assessmentId) }),
      },
    });
  } catch (err) {
    console.error('Phone alert failed:', err.message);
    return notSent('failed', err.message);
  }
}
