// AOS26: one door for every message to an academy or a student, by email
// or WhatsApp. Each message gets a row in the message log
// (notification_logs) with who it went to, its subject and whether it went.
//
// Email goes through mail.service.js, WhatsApp through whatsapp.service.js.
// While a channel has no real provider set (MAIL_PROVIDER=log or
// WHATSAPP_PROVIDER=none) the message is logged as "not sent", so nobody is
// told a message went when it didn't.

import { mailer } from './mail.service.js';
import { whatsapp } from './whatsapp.service.js';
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

async function sendWhatsApp({ to, text, whatsappTemplate }) {
  if (!whatsapp.isOn()) {
    return { status: 'failed', error: "Not sent: WhatsApp isn't set up yet." };
  }
  try {
    await whatsapp.send({ to, text, template: whatsappTemplate });
    return { status: 'sent' };
  } catch (err) {
    console.error('WhatsApp failed:', err.message);
    return { status: 'failed', error: err.message };
  }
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
 * msg = { channel, to, subject, text, secrets?, trigger, academyId?, studentId?,
 *         whatsappTemplate?: { name, params } }
 * `secrets` (e.g. a new password) are never written to a log.
 * The log keeps who it went to and the subject, never the text.
 * whatsappTemplate is used only on WhatsApp, when its name is set.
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
