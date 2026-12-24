// AOS26: what happened to a message, in the words the owner reads (D-74).
//
// Every route that sends something hands back this same shape, so a login, a
// payment link, a reminder and a message read alike on every page. The website
// shows `words` as they are and uses `status` only for the colour.

import { CHANNEL_WORDS, wordsFor } from './words.js';

const NOTHING_SAVED = { email: 'no email is saved', whatsapp: 'no number is saved' };

/** A provider's reason often starts with "Not sent:" itself, and may have no full stop. */
function reason(error) {
  const text = error.replace(/^(email |whatsapp )?not sent: /i, '').trim();
  return /[.!?)]$/.test(text) ? text : `${text}.`;
}

/** One line, e.g. "Email sent to asha@example.com." or "WhatsApp not sent: no number is saved." */
export function messageResultWords({ channel, to, status, error }) {
  const name = wordsFor(CHANNEL_WORDS, channel);
  if (status === 'sent') return `${name} sent to ${to}.`;
  if (!to && NOTHING_SAVED[channel]) return `${name} not sent: ${NOTHING_SAVED[channel]}.`;
  return error ? `${name} not sent: ${reason(error)}` : `${name} not sent.`;
}

/**
 * sendMessage's answer -> what the website gets.
 * @param {{ channel: string, to?: string | null, status: 'sent' | 'failed' | 'skipped', error?: string }} result
 */
export function messageResultOut({ channel, to = null, status, error = null }) {
  return { channel, to, status, error, words: messageResultWords({ channel, to, status, error }) };
}
