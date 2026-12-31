// AOS26: pressing Remind or Resend on one row of a table: which row is busy, the
// request, and the short message about how it went (lib/sentToast.js).
import { useState } from 'react';
import { api } from '../api/client.js';
import { pageChanged } from './pageChange.js';
import { sentToast } from './sentToast.js';

/** @param {(toast: string | Error) => void} say */
export function useSend(say) {
  const [busyId, setBusyId] = useState(null);

  /** @param {string} [about] in front of the words, e.g. "Bright Abacus: ". */
  async function send(id, path, about) {
    setBusyId(id);
    try {
      const { sent } = await api(path, { method: 'POST', body: {} });
      say(sentToast([sent].flat(), about));
      pageChanged(); // a list of messages on the page shows it
    } catch (err) {
      say(err);
    } finally {
      setBusyId(null);
    }
  }
  return { busyId, send };
}
