// AOS26: what an outside timer may start (routes/index.js), for when the server
// itself was asleep. Trusted only through CRON_SECRET, never through a login.
//
//   POST /api/public/reminders/run      the reminder check (M07)
//   POST /api/public/competitions/run   the competition clock (#14)

import { timingSafeEqual } from 'node:crypto';
import { config } from '../config/env.js';
import { AppError } from '../utils/httpError.js';
import { tickCompetitionsSafely } from '../services/competition.lifecycle.js';
import { runRemindersSafely } from '../services/reminder.service.js';

/** Goes before each of them. Switched off (404) until CRON_SECRET is set. */
export function requireCronSecret(req, res, next) {
  const secret = config.reminders.cronSecret;
  if (!secret) throw new AppError(404, 'NOT_FOUND', 'Not found.');
  const given = Buffer.from(String(req.get('x-cron-secret') ?? ''));
  const wanted = Buffer.from(secret);
  // timingSafeEqual: compare without leaking how many letters matched.
  if (given.length !== wanted.length || !timingSafeEqual(given, wanted)) {
    throw new AppError(401, 'NOT_ALLOWED', 'Wrong or missing secret.');
  }
  next();
}

export async function runReminders(req, res) {
  res.json({ summary: await runRemindersSafely() });
}

export async function runCompetitions(req, res) {
  const result = await tickCompetitionsSafely();
  if (result.busy) throw new AppError(409, 'BUSY', 'Competition clock is already running.');
  res.json({ ok: true });
}
