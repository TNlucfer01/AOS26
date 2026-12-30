// AOS26: alerts on phones through Firebase Cloud Messaging (FCM HTTP v1): the
// Student app's in-app messages (Academy app #98, AD-20) and the Academy app's
// Phone alerts (Academy app #184).
//
// How it works, in two calls:
//   1. Sign in as the service account: make a short JWT signed with its
//      private key and swap it at Google for an access token (kept until it
//      is about to expire).
//   2. POST one message per device token to
//      https://fcm.googleapis.com/v1/projects/<project_id>/messages:send
// No npm package is needed: Node's crypto signs the JWT (RS256).
//
// The key comes only from FCM_SERVICE_ACCOUNT (config/env.js). Without it
// pushSender() returns null: in-app messages are saved in the inbox only, and
// academies get no alerts.

import { createSign } from 'node:crypto';
import { config } from '../config/env.js';

const SCOPE = 'https://www.googleapis.com/auth/firebase.messaging';
// Without it, a Google that never answers would hold up every reminder after it.
const TIMEOUT_MS = 10_000;
const DEFAULT_TOKEN_URI = 'https://oauth2.googleapis.com/token';

/**
 * Reads the service account JSON. Returns null when it is empty, not JSON,
 * or misses the fields FCM needs, so a bad key acts like no key.
 */
export function parseServiceAccount(raw) {
  if (!raw) return null;
  let account;
  try {
    account = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!account?.project_id || !account.client_email || !account.private_key) return null;
  return account;
}

const base64url = (value) => Buffer.from(value).toString('base64url');

/** The signed JWT that asks Google for an FCM access token. */
function signInJwt(account, nowSeconds) {
  const header = base64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claims = base64url(
    JSON.stringify({
      iss: account.client_email,
      scope: SCOPE,
      aud: account.token_uri ?? DEFAULT_TOKEN_URI,
      iat: nowSeconds,
      exp: nowSeconds + 3600,
    }),
  );
  const signature = createSign('RSA-SHA256')
    .update(`${header}.${claims}`)
    .sign(account.private_key, 'base64url');
  return `${header}.${claims}.${signature}`;
}

/**
 * The FCM adapter: async ({ tokens, title, body, data? }) that pushes one
 * message to each device token. One phone's failure is logged and never stops
 * the others. Returns { accepted, gone }: how many phones took it, and the tokens
 * of phones that no longer exist. Throws only when the sign-in is refused. Takes the account, fetch and the clock as
 * arguments, so a test can check the requests.
 */
export function fcmAdapter({
  serviceAccount,
  fetch = (...args) => globalThis.fetch(...args),
  now = Date.now,
}) {
  let access = null; // { token, until } in ms

  async function accessToken() {
    if (access && access.until > now()) return access.token;
    const tokenUri = serviceAccount.token_uri ?? DEFAULT_TOKEN_URI;
    const res = await fetch(tokenUri, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion: signInJwt(serviceAccount, Math.floor(now() / 1000)),
      }).toString(),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) throw new Error(`FCM sign-in refused (HTTP ${res.status})`);
    const json = await res.json();
    // Renew a minute early, so a token never expires mid-send.
    access = { token: json.access_token, until: now() + (Number(json.expires_in ?? 3600) - 60) * 1000 };
    return access.token;
  }

  return async function push({ tokens, title, body, data }) {
    const auth = await accessToken();
    const url = `https://fcm.googleapis.com/v1/projects/${serviceAccount.project_id}/messages:send`;
    let accepted = 0;
    const gone = [];
    async function pushTo(token) {
      // High: a sleeping phone gets it at once.
      const message = { token, notification: { title, body }, android: { priority: 'high' } };
      if (data) message.data = data; // FCM data values must be strings
      const res = await fetch(url, {
        method: 'POST',
        headers: { Authorization: `Bearer ${auth}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ message }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (res.ok) {
        accepted += 1;
        return;
      }
      // Only this code means the phone is gone; a plain 404 can be a wrong project.
      if ((await res.text()).includes('UNREGISTERED')) gone.push(token);
      else console.error(`FCM refused the push (HTTP ${res.status})`);
    }
    await Promise.all(
      tokens.map((token) => pushTo(token).catch((err) => console.error('Push failed:', err.message))),
    );
    return { accepted, gone };
  };
}

// One adapter per key, so the sign-in is reused between messages.
let cached = { raw: null, push: null };

/** The push sender for the FCM key in the settings, or null when there is no usable key. */
export function pushSender() {
  const raw = config.fcm.serviceAccount;
  if (cached.raw !== raw) {
    const account = parseServiceAccount(raw);
    cached = { raw, push: account ? fcmAdapter({ serviceAccount: account }) : null };
  }
  return cached.push;
}
