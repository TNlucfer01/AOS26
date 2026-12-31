// AOS26: Reminders a family gets by itself (D-95), so nobody misses an exam or a
// test because they forgot:
//   the evening before an exam   from 6 pm in India
//   the hour before the Slot
//   the day an Assessment ends   in its last 4 hours, only if not started yet
// In-app with a Phone alert, like every Reminder to a family (AD-20), and once
// each: the message log's key says so. They run on the clocks that are there
// already (competitions and assessments), so `now` is passed in.

import { query } from '../config/db.js';
import { dateToIstDayHour, dayTimeWords, indiaDay } from '../utils/indiaTime.js';
import { formatSlot } from './competition.rules.js';
import { familyMessageKey, sendFamilyMessage } from './familyMessage.service.js';

const HOUR_MS = 60 * 60 * 1000;
/** No Reminder that Markitech times itself rings a family's phone outside 8 am to 9 pm... */
const isFamilyTime = (hour) => hour >= 8 && hour < 21;
/** ...but the one for an early or a late Slot does: they have to be ready then. */
const isExamTime = (hour) => hour >= 5 && hour < 23;
const LAST_HOURS = 4;

/** Paid entries of exams on the India day of `at`, with what is needed to tell the family. */
async function entriesOn(at, slot = null) {
  const { rows } = await query(
    `SELECT c.id AS competition_id, c.name AS competition_name, c.exam_opens_at,
            r.id, r.slot, r.academy_id, r.student_id, s.name AS student_name
       FROM competitions c
       JOIN registrations r ON r.competition_id = c.id AND r.paid
       JOIN students s ON s.id = r.student_id
      WHERE c.status IN ('registration_open', 'exam_live')
        AND (c.exam_opens_at AT TIME ZONE 'Asia/Kolkata')::date
            = ($1::timestamptz AT TIME ZONE 'Asia/Kolkata')::date
        AND ($2::smallint IS NULL OR r.slot = $2)
        AND NOT EXISTS (SELECT 1 FROM competition_attempts ca WHERE ca.registration_id = r.id)
      ORDER BY r.id`,
    [at, slot],
  );
  return rows;
}

/** The day and the Slot are in the key: an exam that moves gets its Reminders again. */
const onceFor = (r, kind) => ['comp', r.competition_id, kind, r.id, indiaDay(r.exam_opens_at), r.slot];

/** One after another: a big competition must not take every database connection. */
async function tell(rows, kind, words) {
  for (const r of rows) {
    await sendFamilyMessage({
      trigger: 'competition_exam_details',
      academyId: r.academy_id,
      studentId: r.student_id,
      about: r.competition_name,
      once: onceFor(r, kind),
      ...words(r),
    });
  }
}

/** Skips entries whose key is in the log already, so a clock that runs every minute asks once. */
async function notTold(rows, kind) {
  if (!rows.length) return rows;
  const key = (r) => familyMessageKey(onceFor(r, kind));
  const { rows: told } = await query(
    'SELECT period_key FROM notification_logs WHERE period_key = ANY($1::text[])',
    [rows.map(key)],
  );
  const done = new Set(told.map((t) => t.period_key));
  return rows.filter((r) => !done.has(key(r)));
}

export async function sendExamReminders(now = new Date()) {
  const { hour } = dateToIstDayHour(now);
  if (hour >= 18 && isFamilyTime(hour)) {
    const tomorrow = await entriesOn(new Date(now.getTime() + 24 * HOUR_MS));
    await tell(await notTold(tomorrow, 'tomorrow'), 'tomorrow', (r) => ({
      subject: `${r.competition_name} is tomorrow`,
      text:
        `Hello,\n\n${r.student_name}'s exam is tomorrow, ${formatSlot(Number(r.slot))}.\n` +
        `Start on time to get every minute. An exam that is missed can't be taken again.\n\nMarkitech`,
    }));
  }
  // The Slot that opens within the hour. The earliest one can open at 0:00, and
  // then the evening's Reminder is the only one.
  const next = new Date(now.getTime() + HOUR_MS);
  if (isExamTime(hour)) {
    const soon = await entriesOn(next, dateToIstDayHour(next).hour);
    await tell(await notTold(soon, 'soon'), 'soon', (r) => ({
      subject: `${r.competition_name} starts soon`,
      text:
        `Hello,\n\n${r.student_name}'s exam is today, ${formatSlot(Number(r.slot))}.\n` +
        `Keep the phone charged and connected, and open the exam when it starts.\n\nMarkitech`,
    }));
  }
}

/** Assessments ending within 4 hours, to the families of students who haven't started. */
export async function sendClosingReminders(now = new Date()) {
  if (!isFamilyTime(dateToIstDayHour(now).hour)) return;
  const { rows } = await query(
    `SELECT t.id AS assessment_id, t.name AS assessment_name, t.ends_at, a.name AS academy_name,
            at.academy_id, s.id AS student_id, s.name AS student_name
       FROM assessments t
       JOIN academies a ON a.id = t.academy_id AND a.login_paused_at IS NULL -- paused: no test opens
       JOIN attempts at ON at.assessment_id = t.id AND at.status = 'assigned'
       JOIN students s ON s.id = at.student_id AND s.status = 'active'
      WHERE t.status = 'sent'
        AND t.ends_at > $1::timestamptz + interval '10 minutes'
        AND t.ends_at <= $1::timestamptz + make_interval(hours => ${LAST_HOURS})
        -- Sent only just now: that message is their Reminder.
        AND t.sent_at <= $1::timestamptz - interval '2 hours'
        -- The academy pressed Remind today: once is enough.
        AND NOT EXISTS (SELECT 1 FROM notification_logs n
                         WHERE n.student_id = s.id AND n.trigger = 'assessment_reminder'
                           AND n.period_key LIKE 'assessment_reminder:' || t.id || ':%'
                           AND n.created_at >= $1::timestamptz - interval '12 hours')
      ORDER BY t.id, s.id`,
    [now],
  );
  for (const r of rows) {
    await sendFamilyMessage({
      trigger: 'assessment_reminder',
      academyId: r.academy_id,
      studentId: r.student_id,
      subject: `${r.assessment_name} ends soon`,
      text:
        `Hello,\n\n${r.student_name} hasn't taken ${r.assessment_name} yet. ` +
        `It ends at ${dayTimeWords(r.ends_at)}.\n\n${r.academy_name}`,
      about: r.assessment_name,
      // The day is in the key: given more days, they are reminded on the new last day.
      once: ['assessment_reminder', r.assessment_id, 'closing', r.student_id, indiaDay(r.ends_at)],
    });
  }
}
