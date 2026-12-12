// AOS26: one door for every message to an academy or a student, by email
// or WhatsApp. Each message gets a row in the message log
// (notification_logs) with who it went to, its subject and whether it went.
//
// Email goes through mail.service.js. With MAIL_PROVIDER=log it is only
// printed in the server log, so it is logged here as "not sent".
// WhatsApp is not set up yet (the provider is still being chosen), so a
// WhatsApp message is logged as "not sent" too. When a provider is chosen,
// only sendWhatsApp() below changes.

import { mailer } from './mail.service.js';
import { notificationStore } from '../models/notification.model.js';
import { config } from '../config/env.js';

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

async function sendWhatsApp() {
  // Stub until a WhatsApp provider is chosen. Never pretend it was sent.
  return { status: 'failed', error: "Not sent: WhatsApp isn't set up yet." };
}

async function sendEmail(message) {
  try {
    await mailer.send(message);
    return config.mailProvider === 'log'
      ? { status: 'failed', error: 'Not sent: no email provider set up yet.' }
      : { status: 'sent' };
  } catch (err) {
    console.error('Email failed:', err.message);
    return { status: 'failed', error: err.message };
  }
}

/**
 * Sends one message on one channel and logs it.
 * msg = { channel, to, subject, text, secrets?, trigger, academyId?, studentId? }
 * `secrets` (e.g. a new password) are never written to a log.
 * The log keeps who it went to and the subject, never the text.
 * Returns { channel, to, status: 'sent' | 'failed' | 'skipped', error? }.
 */
export async function sendMessage(msg) {
  if (!msg.to) {
    return { channel: msg.channel, to: null, status: 'skipped', error: 'No address saved for this.' };
  }
  const logId = await logStep(() =>
    notificationStore.start({
      academyId: msg.academyId ?? null,
      studentId: msg.studentId ?? null,
      trigger: msg.trigger,
      channel: msg.channel,
      recipient: msg.to,
      subject: msg.channel === 'email' ? msg.subject : null,
    }),
  );
  const result =
    msg.channel === 'email'
      ? await sendEmail({ to: msg.to, subject: msg.subject, text: msg.text, secrets: msg.secrets })
      : await sendWhatsApp(msg);
  if (logId) await logStep(() => notificationStore.finish(logId, result));
  return { channel: msg.channel, to: msg.to, ...result };
}
