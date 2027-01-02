// AOS26: the assessment clock (app #19, AD-12). Every minute it closes the
// assessments whose end time has come (held credits of students who never
// started come back) and hands in started attempts whose minutes are up.
// The work is academyAssessmentStore.tick(now), which tests call with their
// own time; this file only runs it on a timer, one run at a time (clock.js). Then the
// families of students who still haven't started a test that ends soon are
// reminded (D-95), and what goes out once a test has ended goes (assessment.ended.js).

import { academyAssessmentStore } from '../models/academyAssessment.model.js';
import { sendAnswersReady, sendEndedAlerts } from './assessment.ended.js';
import { everyMinute, sharedRun } from './clock.js';
import { sendClosingReminders } from './family.reminders.js';

const MINUTE = 60_000;

let lastRun = 0;

/** Asked again while it runs, you get that run's result. */
export const tickAssessmentsSafely = sharedRun(async (now = new Date()) => {
  const result = await academyAssessmentStore.tick(now);
  lastRun = Date.now();
  return result;
});

/** True when the timer has missed its minute: the server slept, or it just started. */
export const assessmentsBehind = () => Date.now() - lastRun > MINUTE;

export const startAssessmentTimer = () =>
  everyMinute({
    assessments: tickAssessmentsSafely,
    'closing Reminders': sendClosingReminders,
    'ended alerts': sendEndedAlerts,
    'right answers': sendAnswersReady,
  });
