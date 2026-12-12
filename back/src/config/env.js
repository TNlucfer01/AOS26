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

  // How emails are sent. Only "log" exists for now: the email is printed in
  // the server log instead of being sent. The real provider is still being
  // decided with the manager, so it plugs in later (see services/mail.service.js).
  mailProvider: process.env.MAIL_PROVIDER || 'log',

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

  // The website address allowed to call this API from a browser (CORS).
  // Comma-separate several, e.g. "http://localhost:5173,https://aos26-web.onrender.com".
  corsOrigins: (process.env.CORS_ORIGIN || 'http://localhost:5173')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
};
