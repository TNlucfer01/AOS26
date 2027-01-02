// AOS26: the same message to many academies with one press (D-103): a few at a time, so
// a slow email service doesn't hold up the page or get everything at once. One that
// fails doesn't stop the rest, and the owner hears who was not reached.

const AT_ONCE = 4;

/**
 * @template T
 * @param {T[]} targets
 * @param {(target: T) => Promise<{ status: string, words: string }[]>} sendOne one call to the
 *   server; what it answers in `sent`
 * @returns {Promise<{ target: T, words: string | null }[]>} in the same order; words is why
 *   nothing went out, or null when something did
 */
export async function sendToAll(targets, sendOne) {
  const results = [];
  let next = 0;
  async function worker() {
    while (next < targets.length) {
      const at = next;
      next += 1;
      try {
        const sent = await sendOne(targets[at]);
        const arrived = sent.some((s) => s.status === 'sent');
        results[at] = { target: targets[at], words: arrived ? null : sent.map((s) => s.words).join(' ') };
      } catch (err) {
        results[at] = { target: targets[at], words: err.message };
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(AT_ONCE, targets.length) }, worker));
  return results;
}

const academies = (n) => (n === 1 ? '1 academy' : `${n} academies`);

/**
 * What the short message at the bottom says after it (Toast): an error when somebody
 * was not reached, so it stays until it is closed.
 * @param {{ target: { name: string }, words: string | null }[]} results
 * @returns {string | Error}
 */
export function sentToAllToast(results) {
  const missed = results.filter((r) => r.words !== null);
  if (missed.length === 0) return `Sent to ${academies(results.length)}.`;
  const reached = results.length - missed.length;
  const reasons = new Set(missed.map((r) => r.words));
  // Usually one reason for all, such as an email service that isn't set up.
  const why = reasons.size === 1 ? ` ${[...reasons][0]}` : '';
  return new Error(
    `Sent to ${reached} of ${academies(results.length)}. Not reached: ${missed.map((r) => r.target.name).join(', ')}.${why}`,
  );
}
