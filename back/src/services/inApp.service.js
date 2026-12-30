// AOS26: the in-app channel's sender (Academy app #98, AD-20, D-73).
// An in-app message is "sent" once its inbox entry is saved. Then, if an FCM
// key is set and the student's phone has a device token, it is also pushed.
// The push is a bonus: a missing key, no token or a refused push never fails
// the message, so Send and Remind never fail because of it. A phone that no
// longer exists (the app was removed, or logged out) is forgotten.

import { inboxStore } from '../models/inbox.model.js';
import { pushSender } from './push.service.js';

/** Who the message log says an in-app message went to. */
export const IN_APP_RECIPIENT = 'Student app';

/**
 * msg = { logId, studentId, academyId, subject, text }. Throws only when the
 * inbox entry can't be saved (then the message log says failed).
 */
export async function sendInApp({ logId, studentId, academyId, subject, text }) {
  if (!logId) throw new Error('The message log is down, so the in-app message was not saved.');
  await inboxStore.add({ logId, studentId, academyId });
  const push = pushSender();
  if (!push) return; // no FCM key: inbox only
  try {
    const tokens = await inboxStore.deviceTokens(studentId);
    if (tokens.length === 0) return;
    const { gone } = await push({
      tokens,
      title: subject ?? 'New message',
      // A closed alert shows one line, so not the greeting.
      body: (text ?? '').replace(/^Hello,\s*/, ''),
      data: { logId: String(logId) },
    });
    if (gone.length > 0) await inboxStore.removeDeviceTokens(gone);
  } catch (err) {
    console.error('Push failed:', err.message);
  }
}
