// AOS26: new logins for academies and students (reset password and
// "send login details"). Sending always makes a NEW password, because the
// old one is only stored as a hash and can't be read back.

import { randomInt } from 'node:crypto';
import { hashPassword } from './password.service.js';
import { sendMessage, CHANNELS } from './messaging.service.js';
import { AppError } from '../utils/httpError.js';
import { config } from '../config/env.js';

// No 0/O or 1/l/I, so it can be read out over the phone without mistakes.
const PASSWORD_LETTERS = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789';

export function newPassword(length = 12) {
  let password = '';
  for (let i = 0; i < length; i += 1) password += PASSWORD_LETTERS[randomInt(PASSWORD_LETTERS.length)];
  return password;
}

/** { username, password, passwordHash } for a username. */
export async function makeLogin(username) {
  const password = newPassword();
  return { username, password, passwordHash: await hashPassword(password) };
}

/**
 * Which channels to send the login on: body.sendBy = ['email', 'whatsapp'].
 * Empty means "show it on screen only".
 */
export function channelsInput(value) {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || value.some((c) => !CHANNELS.includes(c))) {
    throw new AppError(400, 'INVALID', 'Choose email, WhatsApp or both.', 'sendBy');
  }
  return [...new Set(value)];
}

/**
 * Sends a login on each channel. who = { greeting, label, email, whatsapp,
 * academyId, studentId }.
 */
export async function sendLogin(who, login, channels) {
  const results = [];
  const changeNote = who.studentId
    ? 'Please change your password after logging into the Student app.\n\n'
    : '';
  for (const channel of channels) {
    const text =
      `Hello ${who.greeting},\n\nHere is the Abacus Online login for ${who.label}.\n\n` +
      `Username: ${login.username}\nPassword: ${login.password}\n\n` +
      `${changeNote}Please keep it safe. Any older password no longer works.\n\nMarkitech`;
    results.push(
      await sendMessage({
        channel,
        to: channel === 'email' ? who.email : who.whatsapp,
        subject: 'Your Abacus Online login',
        text,
        secrets: [login.password],
        trigger: 'login_details',
        academyId: who.academyId,
        studentId: who.studentId,
        // WhatsApp template gaps: {{1}} who it's for, {{2}} username, {{3}} password.
        whatsappTemplate: {
          name: config.whatsapp.loginTemplate,
          params: [who.label, login.username, login.password],
        },
      }),
    );
  }
  return results;
}
