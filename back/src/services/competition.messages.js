// AOS26: what families are told about a Competition: the exam day and Slot, and
// that results are out; and the Phone alerts academies get about one: registration
// opened, unpaid entries, results out (Academy app #184). When to tell them is
// decided by whoever calls.

import { query } from '../config/db.js';
import { hasPhoneSql } from '../models/academyPhone.model.js';
import { dateToIstDayHour, dayTimeWords } from '../utils/indiaTime.js';
import { isAlertTime, sendAcademyAlert } from './academyAlert.service.js';
import { planActiveSql } from './academy.standing.js';
import { formatExamDetailsMessage, formatResultsMessage } from './competition.rules.js';
import { sendFamilyMessage } from './familyMessage.service.js';

/**
 * Tells one family the exam day and Slot. The first message goes once per
 * registration; a `changed` one goes for every change, so its key has the time.
 * The key also says which competition the message is about.
 */
export async function sendCompetitionExamDetails(comp, reg, { changed = false } = {}) {
  const { day } = dateToIstDayHour(comp.exam_opens_at);
  const msg = formatExamDetailsMessage({
    studentName: reg.student_name,
    competitionName: comp.name,
    examDay: day,
    slot: reg.slot,
    changed,
  });
  // #99 (AD-20): every reminder to a family goes in-app, to the Student
  // app's inbox; only the Student login still goes by email and WhatsApp.
  return [
    await sendFamilyMessage({
      trigger: 'competition_exam_details',
      academyId: reg.academy_id,
      studentId: reg.student_id,
      subject: msg.subject,
      text: msg.text,
      about: comp.name,
      once: ['comp', comp.id, 'reg', reg.id, ...(changed ? [Date.now()] : [])],
    }),
  ];
}

/**
 * One "results are out" message per paid student, Absent ones too. Only the
 * timer sends them, so no request waits for it. Whoever is in the message log is
 * skipped, so nobody gets two; one that failed is tried again by the reminder
 * check (notificationStore.listToRetry).
 * Results older than a day stay quiet: they were out before this existed.
 */
export async function sendResultMessages() {
  const { rows } = await query(
    `SELECT c.id AS competition_id, c.name AS competition_name, r.id, r.academy_id, r.student_id,
            s.name AS student_name
       FROM competitions c
       JOIN registrations r ON r.competition_id = c.id AND r.paid
       JOIN students s ON s.id = r.student_id
      WHERE c.status = 'results_released'
        AND c.results_released_at > now() - interval '1 day'
        AND NOT EXISTS (SELECT 1 FROM notification_logs n
                         WHERE n.trigger = 'competition_results' AND n.student_id = r.student_id
                           AND n.period_key LIKE 'comp:' || c.id || ':results:%')
      ORDER BY r.id`,
  );
  // One after another: a big competition must not take every database connection.
  for (const r of rows) {
    const { subject, text } = formatResultsMessage({
      studentName: r.student_name,
      competitionName: r.competition_name,
    });
    await sendFamilyMessage({
      trigger: 'competition_results',
      academyId: r.academy_id,
      studentId: r.student_id,
      subject,
      text,
      about: r.competition_name,
      once: ['comp', r.competition_id, 'results', r.id],
    });
  }
}

// ---- Phone alerts to academies (Academy app #184) ----------------------------
// Each goes once per Competition and academy. Only academies with a phone that can
// get it are looked up, so one whose first phone registers while the alert is
// still due gets it then.

/** True while academy `a` has no `trigger` alert about Competition `c` yet. */
const notAlertedSql = (trigger) =>
  `NOT EXISTS (SELECT 1 FROM notification_logs n
                WHERE n.academy_id = a.id AND n.trigger = '${trigger}' AND n.channel = 'phone_alert'
                  AND n.period_key = 'comp:' || c.id)`;

async function sendCompetitionAlerts(rows, trigger, page, words) {
  for (const r of rows) {
    await sendAcademyAlert({
      trigger,
      page,
      academyId: Number(r.academy_id),
      competitionId: r.competition_id,
      periodKey: `comp:${r.competition_id}`,
      ...words(r),
    });
  }
}

/**
 * Registration has just been opened by the Owner: every academy with an active
 * plan is told. Never throws, so the caller needn't wait for it.
 */
export async function sendRegistrationOpened(comp) {
  try {
    const { rows } = await query(
      `SELECT a.id AS academy_id, $1::bigint AS competition_id FROM academies a
        WHERE ${planActiveSql('a')} AND ${hasPhoneSql} ORDER BY a.id`,
      [comp.id],
    );
    await sendCompetitionAlerts(rows, 'competition_opened', 'competition', () => ({
      subject: `${comp.name}: registration is open`,
      text: `You can register your students now. The exam is on ${dayTimeWords(comp.exam_opens_at)}.`,
    }));
  } catch (err) {
    console.error('Registration opened alerts failed:', err.message);
  }
}

/**
 * The day before the exam (in India, 9 am to 8 pm): each academy with unpaid
 * entries is told, because they are removed when the exam opens. Fee 0 counts as paid.
 */
export async function sendUnpaidAlerts(now = new Date()) {
  if (!isAlertTime(now)) return;
  const { rows } = await query(
    `SELECT a.id AS academy_id, c.id AS competition_id, c.name, c.exam_opens_at, count(*)::int AS unpaid
       FROM competitions c
       JOIN registrations r ON r.competition_id = c.id AND NOT r.paid
       JOIN academies a ON a.id = r.academy_id
      WHERE c.status = 'registration_open' AND c.fee_per_student_paise > 0
        AND (c.exam_opens_at AT TIME ZONE 'Asia/Kolkata')::date
            = ($1::timestamptz AT TIME ZONE 'Asia/Kolkata')::date + 1
        AND ${hasPhoneSql} AND ${notAlertedSql('competition_unpaid')}
      GROUP BY a.id, c.id
      ORDER BY c.id, a.id`,
    [now],
  );
  await sendCompetitionAlerts(rows, 'competition_unpaid', 'competition', (r) => ({
    subject: `${r.name}: ${r.unpaid} unpaid ${r.unpaid === 1 ? 'student' : 'students'}`,
    text: `Pay before the exam opens on ${dayTimeWords(r.exam_opens_at)}. Unpaid students are removed then.`,
  }));
}

/**
 * Results are out: each academy with a paid entry is told, also when its students
 * were Absent. Older than a day stays quiet, the same as sendResultMessages.
 */
export async function sendResultAlerts() {
  const { rows } = await query(
    `SELECT a.id AS academy_id, c.id AS competition_id, c.name
       FROM competitions c JOIN academies a ON ${hasPhoneSql}
      WHERE c.status = 'results_released'
        AND c.results_released_at > now() - interval '1 day'
        AND EXISTS (SELECT 1 FROM registrations r
                     WHERE r.competition_id = c.id AND r.academy_id = a.id AND r.paid)
        AND ${notAlertedSql('competition_results_academy')}
      ORDER BY c.id, a.id`,
  );
  await sendCompetitionAlerts(rows, 'competition_results_academy', 'competition_results', (r) => ({
    subject: `${r.name} results are out`,
    text: 'See how your students did.',
  }));
}
