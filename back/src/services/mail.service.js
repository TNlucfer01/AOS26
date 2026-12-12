// AOS26: one small door for every email the API sends.
//
// Routes call mailer.send({ to, subject, text, secrets? }) and never care HOW
// it is sent. `secrets` lists words in the text that must not be printed in
// a log, such as a new academy's first password.
//
// Which provider is used comes from MAIL_PROVIDER (see config/env.js):
//   log    = print the email in the server log, send nothing (the default)
//   resend = send through Resend (https://resend.com), needs RESEND_API_KEY
//   brevo  = send through Brevo (https://www.brevo.com), needs BREVO_API_KEY
// Both real providers are plain HTTPS calls with fetch, so no extra npm
// package is needed. Keys live only in environment variables (Render's
// Environment page), never in code.

import { config } from '../config/env.js';

/** Fails with a clear message when a setting the provider needs is empty. */
function need(value, name) {
  if (!value) throw new Error(`Email not sent: ${name} is empty. Set it in the API's environment.`);
  return value;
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

const providers = {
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
  async resend({ to, subject, text }) {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${need(config.mail.resendApiKey, 'RESEND_API_KEY')}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ from: need(config.mail.from, 'MAIL_FROM'), to: [to], subject, text }),
    });
    if (!res.ok) throw await failure('Resend', res);
  },

  // Brevo: POST https://api.brevo.com/v3/smtp/email with the key in "api-key".
  // MAIL_FROM's address must be a sender you have added in Brevo.
  async brevo({ to, subject, text }) {
    const from = parseFrom(need(config.mail.from, 'MAIL_FROM'));
    const res = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: {
        'api-key': need(config.mail.brevoApiKey, 'BREVO_API_KEY'),
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({ sender: from, to: [{ email: to }], subject, textContent: text }),
    });
    if (!res.ok) throw await failure('Brevo', res);
  },
};

/** "Markitech <login@markitech.in>" -> { name: 'Markitech', email: 'login@markitech.in' }. */
export function parseFrom(from) {
  const match = /^\s*(.*?)\s*<([^>]+)>\s*$/.exec(from);
  return match ? { name: match[1] || undefined, email: match[2] } : { email: from.trim() };
}

export const MAIL_PROVIDERS = Object.keys(providers);

// Routes call mailer.send(...). Tests replace mailer.send to catch emails.
export const mailer = {
  /** Send one email. Throws if MAIL_PROVIDER names a provider we don't have. */
  async send(message) {
    const send = providers[config.mailProvider];
    if (!send) {
      throw new Error(`Unknown MAIL_PROVIDER "${config.mailProvider}". Known: ${MAIL_PROVIDERS.join(', ')}`);
    }
    await send(message);
  },
};
