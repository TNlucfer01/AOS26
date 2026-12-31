// AOS26: the one way work runs on a clock: the Assessments, the Competitions and the
// Reminder check. Each had its own rule for "it is already running".

/**
 * The same work, once at a time: whoever asks while it runs waits for that run and
 * gets its result, so a hundred students at the opening minute make one run.
 */
export function sharedRun(work) {
  let running = null;
  return (...args) => {
    running ??= Promise.resolve()
      .then(() => work(...args))
      .finally(() => {
        running = null;
      });
    return running;
  };
}

/** Does one job. One that fails is logged, and the others still go. Returns true when it went well. */
export async function attempt(what, job) {
  try {
    await job();
    return true;
  } catch (err) {
    console.error(`Clock, ${what}:`, err.message);
    return false;
  }
}

/** Runs { name: job } every minute, one after another in this order. */
export function everyMinute(jobs) {
  // A job still busy from the last minute isn't started twice.
  const list = Object.entries(jobs).map(([what, job]) => [what, sharedRun(() => job())]);
  const timer = setInterval(async () => {
    for (const [what, job] of list) await attempt(what, job);
  }, 60_000);
  timer.unref?.();
  return timer;
}
