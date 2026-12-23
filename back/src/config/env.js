// AOS26: one place that reads environment variables.
//
// Why: if every file read process.env on its own, a typo in one name would
// fail silently. Here we read each value once, give safe defaults for local
// work, and stop the server early with a clear message if something required
// is missing in production.

const isProduction = process.env.NODE_ENV === 'production';

function required(name, devDefault) {
  const value = process.env[name];
  if (value) return value;
  if (!isProduction && devDefault !== undefined) return devDefault;
  throw new Error(`Missing environment variable ${name}. See back/.env.example.`);
}

export const config = {
  isProduction,
  port: Number(process.env.PORT) || 4000,

  // Postgres connection string. On Supabase use the "Session pooler" string
  // (Project → Connect). Render can't reach Supabase's direct host (IPv6 only).
  databaseUrl: process.env.DATABASE_URL || '',

  // Supabase needs SSL; a local Postgres on your PC usually doesn't.
  databaseSsl: (process.env.DATABASE_SSL ?? 'true') !== 'false',

  // Secret used to sign login tokens (M01). Long and random in production.
  jwtSecret: required('JWT_SECRET', 'dev-only-secret-change-me'),

  // The website's own address, used to build links in emails, e.g. the
  // password reset link: <appUrl>/reset-password?token=...
  appUrl: required('APP_URL', 'http://localhost:5173').replace(/\/+$/, ''),

  // Where parents' messages send students to take an assessment (Academy app
  // #17): <studentAppUrl>/assessments/<code>. The Student app isn't built
  // yet; until STUDENT_APP_URL is set the link points under the website.
  studentAppUrl: (
    process.env.STUDENT_APP_URL ||
    `${(process.env.APP_URL || 'http://localhost:5173').replace(/\/+$/, '')}/student`
  ).replace(/\/+$/, ''),

  // The newest Student app (student app #15). Older apps show "A new version
  // is ready" with a button to the download page. Change both when a release
  // can be downloaded, never before. While one is empty, no app shows it.
  // The Student login message carries downloadUrl too (student app #17).
  studentApp: {
    newestVersion: process.env.STUDENT_APP_VERSION || '', // like 1.2.0
    downloadUrl: process.env.STUDENT_APP_DOWNLOAD_URL || '',
  },

  // How emails are sent (see services/mail.service.js):
  //   log = print in the server log, send nothing (default for local work)
  //   resend / brevo = really send, using that service's API key below.
  //   smtp = really send through a mail server (e.g. Gmail), settings below.
  mailProvider: process.env.MAIL_PROVIDER || 'log',
  mail: {
    // Who the email comes from, e.g. "Markitech <login@markitech.in>".
    // The domain must be verified with the email service.
    from: process.env.MAIL_FROM || '',
    resendApiKey: process.env.RESEND_API_KEY || '',
    brevoApiKey: process.env.BREVO_API_KEY || '',
    smtp: {
      host: process.env.SMTP_HOST || '',
      // 587 = start plain, then switch to encryption (STARTTLS). 465 = encrypted from the start.
      port: Number(process.env.SMTP_PORT) || 587,
      user: process.env.SMTP_USER || '',
      // For Gmail this is an App Password, not the account's normal password.
      pass: process.env.SMTP_PASS || '',
    },
  },

  // How WhatsApp messages are sent (see services/whatsapp.service.js):
  //   none = send nothing, log as "not sent" (default)
  //   meta = Meta's WhatsApp Cloud API.
  whatsapp: {
    provider: process.env.WHATSAPP_PROVIDER || 'none',
    token: process.env.WHATSAPP_TOKEN || '',
    phoneNumberId: process.env.WHATSAPP_PHONE_NUMBER_ID || '',
    apiVersion: process.env.WHATSAPP_API_VERSION || 'v21.0',
    // Approved template names in WhatsApp Manager. Empty = plain text.
    loginTemplate: process.env.WHATSAPP_TEMPLATE_LOGIN || '',
    studentLoginTemplate: process.env.WHATSAPP_TEMPLATE_STUDENT_LOGIN || '',
    reminderTemplate: process.env.WHATSAPP_TEMPLATE_REMINDER || '',
    usageTemplate: process.env.WHATSAPP_TEMPLATE_USAGE || '',
    templateLanguage: process.env.WHATSAPP_TEMPLATE_LANG || 'en',
    // Added in front of 10-digit numbers saved without a country code.
    countryCode: process.env.WHATSAPP_COUNTRY_CODE || '91',
  },

  // Razorpay (online payments for renewals and add-ons). The keys come only
  // from environment variables, never from code. While they are empty the
  // website still works: payments are marked paid by hand, and the
  // "Razorpay link" button explains that Razorpay isn't set up yet.
  // Use test keys (rzp_test_...) until Markitech is ready to take real money.
  razorpay: {
    keyId: process.env.RAZORPAY_KEY_ID || '',
    keySecret: process.env.RAZORPAY_KEY_SECRET || '',
    // Set in Razorpay Dashboard > Webhooks for the address
    // <API address>/api/public/razorpay/webhook (event: payment_link.paid).
    webhookSecret: process.env.RAZORPAY_WEBHOOK_SECRET || '',
  },

  // In-app messages to families (Academy app #98, AD-20). Every in-app
  // message is saved in the family's inbox; it is also pushed to their phone
  // through Firebase Cloud Messaging when this key is set and the phone has
  // registered a device token. FCM_SERVICE_ACCOUNT is the whole service
  // account JSON (Firebase console > Project settings > Service accounts >
  // Generate new private key), pasted as one line. Set it only on Render,
  // never in the repo. Empty (or not valid JSON) = the push is skipped and
  // the inbox entry is still saved.
  fcm: {
    serviceAccount: process.env.FCM_SERVICE_ACCOUNT || '',
  },

  // Automatic reminders (services/reminder.service.js).
  reminders: {
    // The API checks every hour while it is awake. REMINDERS_AUTO=off stops
    // that (the Settings page's "Check now" button still works).
    autoCheck: (process.env.REMINDERS_AUTO ?? 'on') !== 'off',
    // Lets an outside timer run the check: POST /api/public/reminders/run
    // with the header x-cron-secret. Empty = that address is switched off.
    cronSecret: process.env.CRON_SECRET || '',
  },

  // One log line per request (middlewares/requestLogger.js). LOG_REQUESTS=off
  // hides them. Off by default under `node --test` (Node sets
  // NODE_TEST_CONTEXT there), so test output stays readable.
  logRequests: (process.env.LOG_REQUESTS ?? (process.env.NODE_TEST_CONTEXT ? 'off' : 'on')) !== 'off',

  // The website address allowed to call this API from a browser (CORS).
  // Comma-separate several, e.g. "http://localhost:5173,https://aos26-web.onrender.com".
  corsOrigins: (process.env.CORS_ORIGIN || 'http://localhost:5173')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
};
