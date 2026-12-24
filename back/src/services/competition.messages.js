// AOS26: what families are told about a Competition: the exam day and Slot, and
// that results are out. When to tell them is decided by whoever calls.

import { query } from '../config/db.js';
import { dateToIstDayHour } from '../utils/indiaTime.js';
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
