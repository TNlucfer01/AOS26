// AOS26: the phone_alert channel's sender (Academy app #184, D-73): one alert to
// an academy's phones through Firebase. "Sent" means at least one phone took it.
// Who gets an alert, and when, is decided in academyAlert.service.js.

import { academyPhoneStore } from '../models/academyPhone.model.js';
import { pushSender } from './push.service.js';

/** msg = { tokens, subject, text, data }. Throws when no phone took the alert. */
export async function sendPhoneAlert({ tokens, subject, text, data }) {
  const { accepted, gone } = await pushSender()({ tokens, title: subject, body: text, data });
  if (gone.length > 0) {
    // The alert has gone out by now, so a slip here must not say it failed.
    await academyPhoneStore
      .forget(gone)
      .catch((err) => console.error('Forgetting a phone failed:', err.message));
  }
  if (accepted === 0) throw new Error('No phone accepted the alert.');
}
