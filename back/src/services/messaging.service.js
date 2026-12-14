// AOS26: one door for every message to an academy or a student, by email
// or WhatsApp. Each message gets a row in the message log
// (notification_logs) with who it went to, its subject and whether it went.
//
// Each channel goes through its Message transport (transport.js, D-73).
// While a channel has no real provider set (MAIL_PROVIDER=log or
// WHATSAPP_PROVIDER=none) the message is logged as "not sent", so nobody is
// told a message went when it didn't.

import { transportFor } from './transport.js';
import { notificationStore } from '../models/notification.model.js';
import { AppError } from '../utils/httpError.js';
import { email } from '../utils/validate.js';

export const CHANNELS = ['email', 'whatsapp'];

/** Runs a message-log write. If the log fails, the message still goes. */
async function logStep(fn) {
  try {
    return await fn();
  } catch (err) {
    console.error('Message log failed:', err.message);
    return undefined;
  }
}

/** Is this channel set up to really send? (email: MAIL_PROVIDER, WhatsApp: WHATSAPP_PROVIDER) */
export function channelReady(channel) {
  return transportFor(channel).ready;
}

/** Sends on the right channel's transport. Returns { status: 'sent' | 'failed', error? }. */
async function deliver(msg) {
  const transport = transportFor(msg.channel);
  try {
    await transport.send(msg);
  } catch (err) {
    console.error(`${msg.channel === 'email' ? 'Email' : 'WhatsApp'} failed:`, err.message);
    return { status: 'failed', error: err.message };
  }
  return transport.ready ? { status: 'sent' } : { status: 'failed', error: transport.notReady };
}

/**
 * Sends one message on one channel and logs it.
 * msg = { channel, to, subject, text, secrets?, trigger, academyId?, studentId?,
 *         periodKey?, whatsappTemplate?: { name, params } }
 * `secrets` (e.g. a new password) are never written to a log, and a message
 * with secrets doesn't keep its text, so it can't be resent.
 * periodKey: an automatic reminder sends only once per key. If a row with the
 * same key exists, nothing is sent and status is 'skipped'.
 * whatsappTemplate is used only on WhatsApp, when its name is set.
 * Returns { channel, to, status: 'sent' | 'failed' | 'skipped', error? }.
 */
export async function sendMessage(msg) {
  if (!msg.to) {
    return { channel: msg.channel, to: null, status: 'skipped', error: 'No address saved for this.' };
  }
  const keepText = !msg.secrets?.length;
  const logId = await logStep(() =>
    notificationStore.start({
      academyId: msg.academyId ?? null,
      studentId: msg.studentId ?? null,
      trigger: msg.trigger,
      channel: msg.channel,
      recipient: msg.to,
      subject: msg.channel === 'email' ? msg.subject : null,
      periodKey: msg.periodKey ?? null,
      body: keepText ? msg.text : null,
      whatsappTemplate: keepText && msg.whatsappTemplate?.name ? msg.whatsappTemplate : null,
    }),
  );
  // An automatic reminder sends only if its log row was written: no row
  // means it was already sent (or the log is down, and we'd rather not
  // risk sending it twice).
  if (msg.periodKey && !logId) {
    return { channel: msg.channel, to: msg.to, status: 'skipped', error: 'Already sent.' };
  }
  const result = await deliver(msg);
  if (logId) await logStep(() => notificationStore.finish(logId, result));
  return { channel: msg.channel, to: msg.to, ...result };
}

/**
 * Sends a failed message again, from its saved text, to the same address (or
 * an updated email address if given) on the same channel. Throws a clear error
 * when it can't be resent.
 */
export async function resendMessage(id, { recipient } = {}) {
  const row = await notificationStore.findById(id);
  if (!row) throw new AppError(404, 'NOT_FOUND', 'No such message.');
  if (row.status !== 'failed')
    throw new AppError(409, 'NOT_FAILED', 'Only a failed message can be sent again.');
  if (row.body === null) {
    throw new AppError(
      409,
      'CANT_RESEND',
      row.trigger === 'login_details'
        ? "A login can't be resent, because its password isn't stored. Use Send login to make a new one."
        : "This message's text wasn't kept, so it can't be resent.",
    );
  }
  let nextRecipient = null;
  if (recipient !== undefined) {
    if (row.channel !== 'email') {
      throw new AppError(400, 'INVALID_CHANNEL', 'Only email recipients can be edited.', 'recipient');
    }
    nextRecipient = email(recipient, 'recipient');
  }
  if (!(await notificationStore.startAgain(id, nextRecipient))) {
    throw new AppError(409, 'NOT_FAILED', 'This message is already being sent again.');
  }
  const to = nextRecipient ?? row.recipient;
  const result = await deliver({
    channel: row.channel,
    to,
    subject: row.subject,
    text: row.body,
    whatsappTemplate: row.whatsapp_template ?? undefined,
  });
  await notificationStore.finish(id, result);
  return { id: Number(id), channel: row.channel, to, ...result };
}
