// AOS26: the assessment clock (app #19, AD-12). Every minute it closes the
// assessments whose end time has come (held credits of students who never
// started come back) and hands in started attempts whose minutes are up.
// The work is academyAssessmentStore.tick(now), which tests call with their
// own time; this file only runs it on a timer, one run at a time.

import { academyAssessmentStore } from '../models/academyAssessment.model.js';

let running = false;

export async function tickAssessmentsSafely(now = new Date()) {
  if (running) return { busy: true };
  running = true;
  try {
    return await academyAssessmentStore.tick(now);
  } finally {
    running = false;
  }
}

export function startAssessmentTimer() {
  const run = () =>
    tickAssessmentsSafely().catch((err) => console.error('Assessment clock error:', err.message));
  const timer = setInterval(run, 60_000);
  timer.unref?.();
  return timer;
}
