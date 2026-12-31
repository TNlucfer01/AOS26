// AOS26: one door for every message to an academy or a student, by email,
// WhatsApp or in-app (the family's inbox in the Student app, #98). Each
// message gets a row in the message log
// (notification_logs) with who it went to, its subject and whether it went.
//
// Each channel goes through its Message transport (transport.js, D-73).
// While a channel has no real provider set (MAIL_PROVIDER=log or
// WHATSAPP_PROVIDER=none) the message is logged as "not sent", so nobody is
// told a message went when it didn't.

import { transportFor } from './transport.js';
import { IN_APP_RECIPIENT } from './inApp.service.js';
import { notificationStore } from '../models/notification.model.js';
import { AppError } from '../utils/httpError.js';
import { atPace } from '../utils/atPace.js';
import { email } from '../utils/validate.js';

// The channels that send to an address (an email or a phone number). The
// Student login and the Settings test message pick from these only, so
// in-app is never one of them: a family without the app yet must still get
// their first login (AD-20).
export const CHANNELS = ['email', 'whatsapp'];

// The in-app channel (#98, AD-20): family messages (Assessment sent, Remind)
// go only here. It needs the student, not an address.
export const IN_APP = 'in_app';

// Phone alerts to an academy (Academy app #184). Send them with
// sendAcademyAlert, which knows the phones (academyAlert.service.js).
export const PHONE_ALERT = 'phone_alert';

const CHANNEL_NAMES = {
  email: 'Email',
  whatsapp: 'WhatsApp',
  in_app: 'In-app message',
  phone_alert: 'Phone alert',
};

/** Runs a message-log write. If the log fails, the message still goes. */
async function logStep(fn) {
  try {
    return await fn();
  } catch (err) {
    console.error('Message log failed:', err.message);
    return undefined;
  }
}

/** Is this channel set up to really send: a provider chosen, and every setting it needs there? */
export function channelReady(channel) {
  return transportFor(channel).ready;
}

// The log rows of the messages this server is sending right now.
const busy = new Set();

/** Sends on the right channel's transport. Returns { status: 'sent' | 'failed', error? }. */
async function deliver(msg) {
  const transport = transportFor(msg.channel);
  try {
    await transport.send(msg);
  } catch (err) {
    console.error(`${CHANNEL_NAMES[msg.channel] ?? msg.channel} failed:`, err.message);
    return { status: 'failed', error: err.message };
  }
  return transport.ready ? { status: 'sent' } : { status: 'failed', error: transport.notReady };
}

/** Delivers a message whose row is "sending", and writes how it went. */
async function sendAndLog(msg) {
  const id = msg.logId ? Number(msg.logId) : null;
  if (id) busy.add(id);
  try {
    const result = await deliver(msg);
    if (id) await logStep(() => notificationStore.finish(id, result));
    return result;
  } finally {
    busy.delete(id);
  }
}

/**
 * Sends one message on one channel and logs it.
 * msg = { channel, to, subject, text, secrets?, trigger, academyId?, studentId?,
 *         periodKey?, whatsappTemplate?: { name, params }, about?, assessmentId?, competitionId? }
 * An in-app message (channel 'in_app') has no `to`: it goes to the
 * student's inbox, so it needs studentId. `about` is what the message is
 * about (e.g. the assessment name), so Messages sent can search by it.
 * `secrets` (e.g. a new password) are never written to a log, and a message
 * with secrets doesn't keep its text, so it can't be resent.
 * periodKey: an automatic reminder sends only once per key. If a row with the
 * same key exists, nothing is sent and status is 'skipped'.
 * whatsappTemplate is used only on WhatsApp, when its name is set.
 * Returns { channel, to, status: 'sent' | 'failed' | 'skipped', error? }.
 */
export async function sendMessage(input) {
  const inApp = input.channel === IN_APP;
  const msg = inApp ? { ...input, to: input.studentId ? IN_APP_RECIPIENT : null } : input;
  if (!msg.to) {
    return { channel: msg.channel, to: null, status: 'skipped', error: 'No address saved for this.' };
  }
  // A failed Phone alert is not tried again, so its text isn't kept either: that
  // leaves it out of the retry list (listToRetry) and of Resend.
  const keepText = !msg.secrets?.length && msg.channel !== PHONE_ALERT;
  const logId = await logStep(() =>
    notificationStore.start({
      academyId: msg.academyId ?? null,
      studentId: msg.studentId ?? null,
      trigger: msg.trigger,
      channel: msg.channel,
      recipient: msg.to,
      // WhatsApp has no subject; an in-app message keeps it as its title.
      subject: msg.channel === 'whatsapp' ? null : msg.subject,
      about: msg.about ?? null,
      assessmentId: msg.assessmentId ?? null,
      competitionId: msg.competitionId ?? null,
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
  // The in-app transport links its inbox entry to the log row.
  const result = await sendAndLog({ ...msg, logId });
  return { channel: msg.channel, to: msg.to, ...result };
}

/** The message a log row holds, as the transports want it. */
function messageOf(row) {
  return {
    channel: row.channel,
    logId: Number(row.id),
    studentId: row.student_id === null ? null : Number(row.student_id),
    academyId: row.academy_id === null ? null : Number(row.academy_id),
    to: row.recipient,
    subject: row.subject,
    text: row.body,
    whatsappTemplate: row.whatsapp_template ?? undefined,
  };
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
  const result = await sendAndLog({ ...messageOf(row), to });
  return { id: Number(id), channel: row.channel, to, ...result };
}

/**
 * Delivers messages whose rows notificationStore.startAll() has just saved, a few at
 * a time. If the server stops half way, rescueStuckMessages() finds the rest.
 * Returns { sent, failed }. Never throws.
 */
export async function sendSaved(rows) {
  for (const row of rows) busy.add(Number(row.id)); // also those still waiting for their turn
  const results = await atPace(rows, (row) => sendAndLog(messageOf(row)));
  return {
    sent: results.filter((r) => r.status === 'sent').length,
    failed: results.filter((r) => r.status === 'failed').length,
  };
}

const HOUR_MS = 60 * 60 * 1000;

/**
 * Gives messages the server stopped in the middle of a way back: they become
 * failed, so the retries (D-34) and Resend see them. An in-app message from the
 * last hour goes at once: its inbox entry is made once per row, so it can't
 * arrive twice. An older one may be out of date ("is tomorrow"), so it waits
 * for Resend. Runs every minute (startReminderTimer).
 */
export async function rescueStuckMessages(now = new Date()) {
  for (const row of await notificationStore.failStuck([...busy])) {
    if (row.channel !== IN_APP || now - new Date(row.created_at) > HOUR_MS) continue;
    await resendMessage(row.id).catch((err) => console.error(`Message ${row.id} retry failed:`, err.message));
  }
}
