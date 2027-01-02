// AOS26: new logins for academies and students (reset password and
// "send login details"). Sending always sets the password again, because the
// old one is only stored as a hash and can't be read back. An academy gets a
// random password; a student gets one made from their details (D-89).

import { randomInt } from 'node:crypto';
import { hashPassword } from './password.service.js';
import { channelReady, sendMessage, CHANNELS } from './messaging.service.js';
import { AppError } from '../utils/httpError.js';
import { config } from '../config/env.js';
import { studentLoginLink } from './login.link.js';

// No 0/O or 1/l/I, so it can be read out over the phone without mistakes.
const PASSWORD_LETTERS = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789';

export function newPassword(length = 12) {
  let password = '';
  for (let i = 0; i < length; i += 1) password += PASSWORD_LETTERS[randomInt(PASSWORD_LETTERS.length)];
  return password;
}

/**
 * A Student's password, which a parent can work out (D-89): the first 4 letters
 * of the name in small letters, then the last 4 digits of the parent's phone.
 * "S. Anu", 9876543210 -> "sanu3210". Anyone who knows both can guess it:
 * see ADR AOS26-0003.
 */
export function studentPassword({ name, parent_phone: parentPhone }) {
  const letters = name
    .toLowerCase()
    .replace(/[^a-z]/g, '')
    .slice(0, 4);
  const digits = /\d{4}$/.exec(parentPhone ?? '')?.[0];
  if (!letters || !digits) {
    throw new AppError(
      409,
      'STUDENT_DETAILS_MISSING',
      `${name} needs a name in English letters and a parent's phone number before a login can be made. Edit the student first.`,
    );
  }
  return letters + digits;
}

/** { username, password, passwordHash } for a username. Without a password, a random one. */
export async function makeLogin(username, password = newPassword()) {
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
 * Where a login goes when nobody picked (D-93), an Academy's or a Student's:
 * Approve, a first payment made by its link, and an app or website that sends no
 * sendBy. The Send login boxes start from it too. Every channel that is set up,
 * so WhatsApp today and email too once it has a provider. With none set up it
 * is email, so the message log still says why the login didn't go.
 */
export function studentLoginChannels() {
  const ready = CHANNELS.filter(channelReady);
  return ready.length > 0 ? ready : ['email'];
}

/**
 * Sends a login on each channel. who = { greeting, label, email, whatsapp,
 * academyId, studentId }. A student's message also has a link, once the app can be
 * downloaded: it gets the app, and logs them in with one press (D-106).
 */
export async function sendLogin(who, login, channels) {
  const results = [];
  const withApp = Boolean(who.studentId && config.studentApp.downloadUrl);
  const link = withApp && login.passwordHash ? studentLoginLink(who.studentId, login.passwordHash) : null;
  const appPage = link?.url ?? (withApp ? config.studentApp.downloadUrl : '');
  const params = [who.label, login.username, login.password];
  // Meta refuses a gap too many, so the link needs a template of its own.
  const { loginTemplate, studentLoginTemplate } = config.whatsapp;
  const whatsappTemplate =
    appPage && studentLoginTemplate
      ? { name: studentLoginTemplate, params: [...params, appPage] }
      : { name: loginTemplate, params };
  for (const channel of channels) {
    const text =
      `Hello ${who.greeting},\n\nHere is the Abacus Online login for ${who.label}.\n\n` +
      `Username: ${login.username}\nPassword: ${login.password}\n\n` +
      (appPage
        ? `${link ? 'Open this to log in with one press, or to get' : 'Get'} the Student app: ${appPage}\n\n`
        : '') +
      `Please keep it safe. Any older password no longer works.\n\nMarkitech`;
    results.push(
      await sendMessage({
        channel,
        to: channel === 'email' ? who.email : who.whatsapp,
        subject: 'Your Abacus Online login',
        text,
        secrets: [login.password, ...(link ? [link.key] : [])],
        trigger: 'login_details',
        academyId: who.academyId,
        studentId: who.studentId,
        whatsappTemplate,
      }),
    );
  }
  return results;
}
