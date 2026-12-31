// AOS26: one small door for every email the API sends.
//
// Routes call mailer.send({ to, subject, text, secrets?, signal? }) and never care HOW
// it is sent. `secrets` lists words in the text that must not be printed in
// a log, such as a new academy's first password.
//
// Which provider is used comes from MAIL_PROVIDER (see config/env.js):
//   log    = print the email in the server log, send nothing (the default)
//   resend = send through Resend (https://resend.com), needs RESEND_API_KEY
//   brevo  = send through Brevo (https://www.brevo.com), needs BREVO_API_KEY
//   smtp   = send through a mail server such as Gmail, needs SMTP_HOST,
//            SMTP_USER and SMTP_PASS. Uses the nodemailer package.
// Resend and Brevo are plain HTTPS calls with fetch. Keys live only in
// environment variables (Render's Environment page), never in code.
// The adapters are built by emailAdapters(), which takes the settings, fetch
// and SMTP's createTransport as arguments (D-73, ticket #58), so a test can
// pass stand-ins and check the request without patching anything global.
// Note: Render's free plan blocks the SMTP ports (25, 465, 587), so smtp
// only works there on a paid plan.

import nodemailer from 'nodemailer';
import { config } from '../config/env.js';

/** Fails with a clear message when a setting the provider needs is empty. */
function need(value, name) {
  if (!value) throw new Error(`Email not sent: ${name} is empty. Set it in the API's environment.`);
  return value;
}

// What each provider needs, by the name of its setting on the server.
const NEEDS = {
  resend: { RESEND_API_KEY: (s) => s.resendApiKey, MAIL_FROM: (s) => s.from },
  brevo: { BREVO_API_KEY: (s) => s.brevoApiKey, MAIL_FROM: (s) => s.from },
  smtp: {
    SMTP_HOST: (s) => s.smtp.host,
    SMTP_USER: (s) => s.smtp.user,
    SMTP_PASS: (s) => s.smtp.pass,
    MAIL_FROM: (s) => s.from,
  },
};

/** Why no email can really go out, in words for the message log, or null when it can. */
export function whyNoEmail(provider = config.mailProvider, settings = config.mail) {
  if (provider === 'log') return 'no email provider set up yet.';
  if (!NEEDS[provider]) return `MAIL_PROVIDER is "${provider}", which isn't one we know.`;
  return missingSettings(NEEDS[provider], settings);
}

/** "SMTP_PASS isn't set on the server yet.", or null when every needed setting is there. */
export function missingSettings(needs, settings) {
  const names = Object.keys(needs).filter((name) => !needs[name](settings));
  if (!names.length) return null;
  return `${names.join(' and ')} ${names.length > 1 ? "aren't" : "isn't"} set on the server yet.`;
}

/** Turns a provider's error reply into one short line for the message log. */
async function failure(provider, res) {
  let detail = '';
  try {
    const body = await res.json();
    detail = body.message || body.error?.message || body.code || '';
  } catch {
    // The reply wasn't JSON; the status code is enough.
  }
  return new Error(`${provider} refused the email (HTTP ${res.status})${detail ? `: ${detail}` : ''}`);
}

/**
 * The email adapters, one per MAIL_PROVIDER. Each is async ({ to, subject,
 * text, secrets?, signal? }) and throws when the provider refuses.
 * @param {{ settings?: object, fetch?: Function, createTransport?: Function }} [deps]
 */
export function emailAdapters({
  settings = config.mail,
  fetch = globalThis.fetch,
  createTransport = (options) => nodemailer.createTransport(options),
} = {}) {
  return {
    // Development stand-in: prints the email to the server log.
    // In production this means the reset link shows in Render's Logs page,
    // which only people with the Render login can read.
    // Passwords are blanked out, because logs are kept and read by more people.
    async log({ to, subject, text, secrets = [] }) {
      const safe = secrets.reduce((t, secret) => t.replaceAll(secret, '[hidden in log]'), text);
      console.log(
        `\n--- email (not sent: MAIL_PROVIDER=log) ---\nTo: ${to}\nSubject: ${subject}\n\n${safe}\n---\n`,
      );
    },

    // Resend: POST https://api.resend.com/emails with the key as a Bearer token.
    // MAIL_FROM must use a domain you have verified in Resend.
    async resend({ to, subject, text, signal }) {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${need(settings.resendApiKey, 'RESEND_API_KEY')}`,
          'Content-Type': 'application/json',
        },
        signal,
        body: JSON.stringify({ from: need(settings.from, 'MAIL_FROM'), to: [to], subject, text }),
      });
      if (!res.ok) throw await failure('Resend', res);
    },

    // Brevo: POST https://api.brevo.com/v3/smtp/email with the key in "api-key".
    // MAIL_FROM's address must be a sender you have added in Brevo.
    async brevo({ to, subject, text, signal }) {
      const from = parseFrom(need(settings.from, 'MAIL_FROM'));
      const res = await fetch('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: {
          'api-key': need(settings.brevoApiKey, 'BREVO_API_KEY'),
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        signal,
        body: JSON.stringify({ sender: from, to: [{ email: to }], subject, textContent: text }),
      });
      if (!res.ok) throw await failure('Brevo', res);
    },

    // SMTP: log in to the mail server and hand it the email.
    // For Gmail: SMTP_HOST=smtp.gmail.com, SMTP_PORT=587, and MAIL_FROM must
    // use the same address as SMTP_USER (Gmail rewrites any other sender).
    async smtp({ to, subject, text }) {
      const { host, port, user, pass } = settings.smtp;
      const transport = createTransport({
        host: need(host, 'SMTP_HOST'),
        port,
        secure: port === 465, // false on 587: nodemailer upgrades with STARTTLS
        auth: { user: need(user, 'SMTP_USER'), pass: need(pass, 'SMTP_PASS') },
      });
      try {
        await transport.sendMail({ from: need(settings.from, 'MAIL_FROM'), to, subject, text });
      } catch (err) {
        // e.g. "Invalid login" when the App Password is wrong.
        throw new Error(`SMTP refused the email: ${err.message}`, { cause: err });
      }
    },
  };
}

/** "Markitech <login@markitech.in>" -> { name: 'Markitech', email: 'login@markitech.in' }. */
export function parseFrom(from) {
  const match = /^\s*(.*?)\s*<([^>]+)>\s*$/.exec(from);
  return match ? { name: match[1] || undefined, email: match[2] } : { email: from.trim() };
}

export const MAIL_PROVIDERS = Object.keys(emailAdapters());

// Routes call mailer.send(...). Message tests swap the email transport for
// memoryTransport (transport.js); provider tests call emailAdapters() with stand-ins.
export const mailer = {
  /** Send one email. Throws if MAIL_PROVIDER names a provider we don't have. */
  async send(message) {
    const send = emailAdapters()[config.mailProvider];
    if (!send) {
      throw new Error(`Unknown MAIL_PROVIDER "${config.mailProvider}". Known: ${MAIL_PROVIDERS.join(', ')}`);
    }
    await send(message);
  },
};
