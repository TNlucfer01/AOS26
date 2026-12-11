// AOS26: one small door for every email the API sends.
//
// Routes call mailer.send({ to, subject, text, secrets? }) and never care HOW
// it is sent. `secrets` lists words in the text that must not be printed in
// a log, such as a new academy's first password.
// Why: the email provider (Resend, SMTP or something else) is still being
// decided with the manager. When it is chosen, add one more entry to
// `providers` below and set MAIL_PROVIDER to its name. No route changes.

import { config } from '../config/env.js';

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
};

// Routes call mailer.send(...). Tests replace mailer.send to catch emails.
export const mailer = {
  /** Send one email. Throws if MAIL_PROVIDER names a provider we don't have. */
  async send(message) {
    const send = providers[config.mailProvider];
    if (!send) {
      throw new Error(
        `Unknown MAIL_PROVIDER "${config.mailProvider}". Known: ${Object.keys(providers).join(', ')}`,
      );
    }
    await send(message);
  },
};
