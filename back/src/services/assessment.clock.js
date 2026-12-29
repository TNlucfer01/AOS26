// AOS26: the assessment clock (app #19, AD-12). Every minute it closes the
// assessments whose end time has come (held credits of students who never
// started come back) and hands in started attempts whose minutes are up.
// The work is academyAssessmentStore.tick(now), which tests call with their
// own time; this file only runs it on a timer, one run at a time. Then the
// families of students who still haven't started a test that ends soon are
// reminded (D-94).

import { academyAssessmentStore } from '../models/academyAssessment.model.js';
import { sendClosingReminders } from './family.reminders.js';

let running = null;

export async function tickAssessmentsSafely(now = new Date()) {
  // Asked again while it runs: wait for that run, so the caller reads its result.
  running ??= academyAssessmentStore.tick(now).finally(() => {
    running = null;
  });
  return running;
}

export function startAssessmentTimer() {
  const run = () =>
    tickAssessmentsSafely()
      .catch((err) => console.error('Assessment clock error:', err.message))
      .then(() => sendClosingReminders())
      .catch((err) => console.error('Closing reminders error:', err.message));
  const timer = setInterval(run, 60_000);
  timer.unref?.();
  return timer;
}
