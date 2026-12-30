// AOS26: approves many students and sends their logins, a few in each call,
// because the server makes each password slowly. When a call fails or the page
// closes, the students not reached yet stay Waiting approval.

/** The most the server takes in one call (services/student.lifecycle.js). */
export const APPROVE_AT_ONCE = 5;

/** Has a login: approved now, or by a call whose answer was lost. */
const hasLogin = (answer) => answer.ok || answer.code === 'ALREADY_APPROVED';

/**
 * @param {object[]} students
 * @param {object} options
 * @param {(ids: number[]) => Promise<object[]>} options.approve one call to the server
 * @param {object[]} [options.done] what an earlier go already did, to go on from there
 * @param {(done: object[]) => void} [options.onProgress] after each call
 * @param {() => boolean} [options.isClosed] stop after the call under way
 * @returns {Promise<{ done: object[], stopped: string | null }>} done: { student, approved, words }
 *   for each student reached; words is what the owner must know, or null. stopped: why it ended early
 */
export async function approveAll(
  students,
  { approve, done: before = [], onProgress = () => {}, isClosed = () => false },
) {
  let done = before;
  while (done.length < students.length && !isClosed()) {
    const batch = students.slice(done.length, done.length + APPROVE_AT_ONCE);
    let answers;
    try {
      answers = await approve(batch.map((s) => s.id));
    } catch (err) {
      return { done, stopped: err.message };
    }
    // An ended plan refuses everyone: stop there, and count nobody it refused.
    const ended = answers.find((a) => a.code === 'NOT_ACTIVE');
    const reached = ended ? batch.slice(0, answers.indexOf(ended)) : batch;
    done = [
      ...done,
      ...reached.map((s) =>
        outcome(
          s,
          answers.find((a) => a.id === s.id),
        ),
      ),
    ];
    onProgress(done);
    if (ended) return { done, stopped: ended.message };
  }
  return { done, stopped: null };
}

function outcome(student, answer) {
  if (!hasLogin(answer)) return { student, approved: false, words: answer.message };
  // It may go by email and WhatsApp (D-93): one that arrived is enough.
  const sent = answer.sent ?? [];
  const arrived = sent.some((s) => s.status === 'sent');
  return { student, approved: true, words: arrived ? null : sent.map((s) => s.words).join(' ') || null };
}
