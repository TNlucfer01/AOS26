// AOS26: what goes out by itself once a test has ended, each once:
//   to the academy   one Phone alert, "52 of 60 finished", when nobody is inside any more (D-108)
//   to a family      the right answers can be seen now, when a sum wasn't right (D-108)
// Both run on the assessment clock, so `now` is passed in. A test that ended more than
// a day ago stays quiet: it was over before this existed, or the server was away.

import { query } from '../config/db.js';
import { hasPhoneSql } from '../models/academyPhone.model.js';
import { dateToIstDayHour } from '../utils/indiaTime.js';
import { sendAcademyAlert } from './academyAlert.service.js';
import { HANDED_IN_SQL, LATE_ANSWERS_SQL } from './assessment.attempt.js';
import { paperLengthSql } from './attempt.result.js';
import { sendFamilyMessages } from './familyMessage.service.js';

/** Tests end at 8 pm unless the academy picks another time, so later than other alerts. */
const isEndedTime = (hour) => hour >= 8 && hour < 22;
/** The same hours as the other Reminders to a family. */
const isFamilyTime = (hour) => hour >= 8 && hour < 21;

/** Tells each academy whose test the clock has closed. One closed early they closed themselves. */
export async function sendEndedAlerts(now = new Date()) {
  if (!isEndedTime(dateToIstDayHour(now).hour)) return;
  const { rows } = await query(
    `SELECT t.id, t.name, t.academy_id, count(at.id)::int AS given,
            count(at.id) FILTER (WHERE at.status IN ${HANDED_IN_SQL})::int AS finished
       FROM assessments t
       JOIN academies a ON a.id = t.academy_id AND ${hasPhoneSql}
       JOIN attempts at ON at.assessment_id = t.id
      WHERE t.status = 'closed' AND t.closed_at >= t.ends_at
        AND t.closed_at > $1::timestamptz - interval '1 day' AND t.closed_at <= $1
        AND NOT EXISTS (SELECT 1 FROM notification_logs n
                         WHERE n.academy_id = t.academy_id AND n.trigger = 'assessment_ended'
                           AND n.assessment_id = t.id)
      GROUP BY t.id
      -- A student who started keeps their minutes: the numbers are final after that.
     HAVING count(at.id) FILTER (WHERE at.status = 'started') = 0
      ORDER BY t.id`,
    [now],
  );
  for (const t of rows) {
    await sendAcademyAlert({
      trigger: 'assessment_ended',
      academyId: Number(t.academy_id),
      subject: `${t.name} has ended`,
      text: `${t.finished} of ${t.given} finished. See the results.`,
      page: 'assessment',
      assessmentId: Number(t.id),
      periodKey: `assessment:${t.id}`,
    });
  }
}

/**
 * Tells the families whose student got a sum wrong or skipped one that the right
 * answers are there. They open when nobody can still answer: the same rule as
 * studentAttemptStore.review (SD-14).
 */
export async function sendAnswersReady(now = new Date()) {
  if (!isFamilyTime(dateToIstDayHour(now).hour)) return;
  const { rows } = await query(
    `SELECT * FROM (
       SELECT t.id AS assessment_id, t.name AS assessment_name, a.name AS academy_name, at.academy_id,
              s.id AS student_id, s.name AS student_name, (${paperLengthSql('at', 's')} - at.score)::int AS not_right
         FROM assessments t
         JOIN academies a ON a.id = t.academy_id AND a.login_paused_at IS NULL -- paused: nobody can look
         JOIN attempts at ON at.assessment_id = t.id AND at.status IN ${HANDED_IN_SQL}
         JOIN students s ON s.id = at.student_id AND s.status = 'active'
        WHERE t.status = 'closed'
          AND t.closed_at > $1::timestamptz - interval '1 day' AND t.closed_at <= $1
          AND NOT EXISTS (SELECT 1 FROM attempts x
                           WHERE x.assessment_id = t.id
                             AND (x.status = 'started'
                                  OR (x.status = 'auto_submitted'
                                      AND x.submitted_at > $1::timestamptz - ${LATE_ANSWERS_SQL})))
          AND NOT EXISTS (SELECT 1 FROM notification_logs n
                           WHERE n.student_id = s.id AND n.trigger = 'answers_ready' AND n.assessment_id = t.id)
     ) ready
      WHERE not_right > 0
      ORDER BY assessment_id, student_id`,
    [now],
  );
  await sendFamilyMessages(
    rows.map((r) => ({
      trigger: 'answers_ready',
      academyId: r.academy_id,
      studentId: r.student_id,
      subject: `${r.assessment_name}: the right answers are ready`,
      text:
        `Hello,\n\n${r.student_name} can now see the right answers of ${r.assessment_name}. ` +
        `${r.not_right === 1 ? '1 sum was not right' : `${r.not_right} sums were not right`}.\n\n${r.academy_name}`,
      about: r.assessment_name,
      assessmentId: r.assessment_id,
      once: ['answers_ready', r.assessment_id, r.student_id],
    })),
  );
}
