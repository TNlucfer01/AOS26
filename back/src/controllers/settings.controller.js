// AOS26: Settings page (S-21) and messages (M07).
//
//   GET  /api/owner/settings/reminders            the six automatic reminders + which channels are set up
//   PUT  /api/owner/settings/reminders/:trigger   { enabled }  switch one on or off
//   POST /api/owner/settings/reminders/run        "Check now": send what is due
//   POST /api/owner/academies/:id/messages        { channels, subject, text }  the owner writes a message
//   POST /api/owner/messages/:id/resend           send a failed message again
//   POST /api/public/reminders/run                for an outside timer, needs the x-cron-secret header

import { timingSafeEqual } from 'node:crypto';
import { AppError } from '../utils/httpError.js';
import { idParam, requiredText } from '../utils/validate.js';
import { config } from '../config/env.js';
import { reminderStore, reminderOut, AUTO_TRIGGERS } from '../models/reminder.model.js';
import { academyStore } from '../models/academy.model.js';
import { sendMessage, resendMessage, channelReady, CHANNELS } from '../services/messaging.service.js';
import { runRemindersSafely } from '../services/reminder.service.js';

function channelsStatus() {
  return { email: channelReady('email'), whatsapp: channelReady('whatsapp') };
}

export async function listReminders(req, res) {
  const rows = await reminderStore.listSettings();
  res.json({
    reminders: rows.map(reminderOut),
    channelsReady: channelsStatus(),
    autoCheck: config.reminders.autoCheck,
  });
}

export async function setReminder(req, res) {
  const trigger = req.params.trigger;
  if (!AUTO_TRIGGERS.includes(trigger)) throw new AppError(404, 'NOT_FOUND', 'No such reminder.');
  if (typeof req.body?.enabled !== 'boolean') {
    throw new AppError(400, 'INVALID', 'Say whether it is on or off.', 'enabled');
  }
  const row = await reminderStore.setEnabled(trigger, req.body.enabled);
  if (!row) throw new AppError(404, 'NOT_FOUND', 'No such reminder.');
  res.json({ reminder: reminderOut(row) });
}

export async function runRemindersNow(req, res) {
  const summary = await runRemindersSafely();
  if (summary.busy) throw new AppError(409, 'BUSY', 'A check is already running. Try again in a minute.');
  if (summary.error) throw new AppError(500, 'CHECK_FAILED', 'The check failed. Try again later.');
  res.json({ summary });
}

/** For an outside timer. Switched off (404) until CRON_SECRET is set. */
export async function runRemindersFromCron(req, res) {
  const secret = config.reminders.cronSecret;
  if (!secret) throw new AppError(404, 'NOT_FOUND', 'Not found.');
  const given = Buffer.from(String(req.get('x-cron-secret') ?? ''));
  const wanted = Buffer.from(secret);
  // timingSafeEqual: compare without leaking how many letters matched.
  if (given.length !== wanted.length || !timingSafeEqual(given, wanted)) {
    throw new AppError(401, 'NOT_ALLOWED', 'Wrong or missing secret.');
  }
  const summary = await runRemindersSafely();
  res.json({ summary });
}

export async function sendAcademyMessage(req, res) {
  const id = idParam(req.params.id, 'academy');
  const academy = await academyStore.findById(id);
  if (!academy) throw new AppError(404, 'NOT_FOUND', 'No such academy.');
  const b = req.body ?? {};
  const channels = Array.isArray(b.channels) ? [...new Set(b.channels)] : [];
  if (channels.length === 0 || channels.some((c) => !CHANNELS.includes(c))) {
    throw new AppError(400, 'INVALID', 'Choose email, WhatsApp or both.', 'channels');
  }
  const text = requiredText(b.text, 'text', { label: 'Message', max: 2000 });
  const subject = channels.includes('email')
    ? requiredText(b.subject, 'subject', { label: 'Subject', max: 150 })
    : null;
  const sent = [];
  for (const channel of channels) {
    sent.push(
      await sendMessage({
        channel,
        to: channel === 'email' ? academy.email : (academy.whatsapp ?? academy.phone),
        subject,
        text,
        trigger: 'owner_message',
        academyId: id,
      }),
    );
  }
  res.json({
    sent: sent.map((r) => ({ channel: r.channel, to: r.to, status: r.status, error: r.error ?? null })),
  });
}

export async function resend(req, res) {
  const result = await resendMessage(idParam(req.params.id, 'message'), {
    recipient: req.body?.recipient,
  });
  res.json({
    sent: { channel: result.channel, to: result.to, status: result.status, error: result.error ?? null },
  });
}
