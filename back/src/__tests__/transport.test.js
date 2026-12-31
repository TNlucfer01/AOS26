// AOS26: the Message transport seam with the in-memory transport (spec #55, ticket #58, D-73).
// No provider and no database: the message log is a list in memory. The FCM
// push tests use a stand-in fetch and a throwaway key, so nothing leaves this computer.

import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';

import { config } from '../config/env.js';
import { inboxStore } from '../models/inbox.model.js';
import { notificationStore } from '../models/notification.model.js';
import { channelsInput, studentLoginChannels } from '../services/login.service.js';
import { channelReady, resendMessage, sendMessage } from '../services/messaging.service.js';
import { fcmAdapter, parseServiceAccount } from '../services/push.service.js';
import { memoryTransport, transportFor, useTransports } from '../services/transport.js';

const realStore = { ...notificationStore };
const savedProvider = config.mailProvider;
let logs;
let undo = () => {};

beforeEach(() => {
  logs = [];
  Object.assign(notificationStore, {
    start: async (entry) => {
      logs.push({ id: logs.length + 1, status: 'sending', ...entry });
      return logs.length;
    },
    finish: async (id, result) => Object.assign(logs[id - 1], result),
    findById: async (id) => logs.find((r) => r.id === Number(id)),
    startAgain: async (id) => {
      const row = logs.find((r) => r.id === Number(id) && r.status === 'failed');
      if (!row) return false;
      row.status = 'sending';
      return true;
    },
  });
});

afterEach(() => {
  undo();
  Object.assign(notificationStore, realStore);
  config.mailProvider = savedProvider;
});

test('a message goes through the channel transport and the log says sent', async () => {
  const email = memoryTransport();
  undo = useTransports({ email });
  const result = await sendMessage({
    channel: 'email',
    to: 'asha@example.com',
    subject: 'Hello',
    text: 'Hi Asha',
    trigger: 'manual',
  });
  assert.equal(result.status, 'sent');
  assert.equal(email.sent.length, 1);
  assert.equal(email.sent[0].to, 'asha@example.com');
  assert.equal(logs[0].status, 'sent');
});

test('a transport that is not set up still logs "not sent" with its own words', async () => {
  const whatsapp = memoryTransport({ ready: false, notReady: "Not sent: WhatsApp isn't set up yet." });
  undo = useTransports({ whatsapp });
  assert.equal(channelReady('whatsapp'), false);
  const result = await sendMessage({ channel: 'whatsapp', to: '9876543210', text: 'Hi', trigger: 'manual' });
  assert.equal(result.status, 'failed');
  assert.equal(result.error, "Not sent: WhatsApp isn't set up yet.");
});

test('a refusal is logged as failed and can be sent again on the same transport', async () => {
  undo = useTransports({ email: memoryTransport({ fail: 'Resend refused the email (HTTP 422)' }) });
  const first = await sendMessage({
    channel: 'email',
    to: 'a@example.com',
    subject: 'S',
    text: 'T',
    trigger: 'manual',
  });
  assert.equal(first.status, 'failed');
  assert.match(first.error, /HTTP 422/);

  const email = memoryTransport();
  undo = useTransports({ email });
  const again = await resendMessage(1);
  assert.equal(again.status, 'sent');
  assert.equal(email.sent[0].text, 'T');
});

test('without a swap, the email transport follows MAIL_PROVIDER', () => {
  config.mailProvider = 'log';
  assert.equal(transportFor('email').ready, false);
  config.mailProvider = 'resend';
  Object.assign(config.mail, { resendApiKey: 'test-key', from: 'login@example.com' });
  assert.equal(transportFor('email').ready, true);
  assert.throws(() => transportFor('fax'), /Unknown message channel/);
});

// Review of 31 Dec 2026, card 26: a provider without its password counted as set up.
test('a channel is set up only when every setting its provider needs is there', async (t) => {
  const saved = { mail: { ...config.mail }, whatsapp: { ...config.whatsapp } };
  t.after(() => {
    Object.assign(config.mail, saved.mail);
    Object.assign(config.whatsapp, saved.whatsapp);
  });
  const smtp = { host: 'smtp.example.com', port: 587, user: 'login', pass: 'test-pass' };
  const all = { from: 'a@example.com', resendApiKey: 'key', brevoApiKey: 'key', smtp };
  const cases = [
    ['resend', 'RESEND_API_KEY', { resendApiKey: '' }],
    ['resend', 'MAIL_FROM', { from: '' }],
    ['brevo', 'BREVO_API_KEY', { brevoApiKey: '' }],
    ['brevo', 'MAIL_FROM', { from: '' }],
    ['smtp', 'SMTP_HOST', { smtp: { ...smtp, host: '' } }],
    ['smtp', 'SMTP_USER', { smtp: { ...smtp, user: '' } }],
    ['smtp', 'SMTP_PASS', { smtp: { ...smtp, pass: '' } }],
    ['smtp', 'MAIL_FROM', { from: '' }],
  ];
  for (const [provider, name, without] of cases) {
    config.mailProvider = provider;
    Object.assign(config.mail, all);
    assert.equal(channelReady('email'), true, `${provider} with everything`);
    Object.assign(config.mail, without);
    assert.equal(channelReady('email'), false, `${provider} without ${name}`);
    assert.equal(transportFor('email').notReady, `Not sent: ${name} isn't set on the server yet.`);
  }

  const meta = { provider: 'meta', token: 'token', phoneNumberId: '12345' };
  Object.assign(config.whatsapp, meta);
  assert.equal(channelReady('whatsapp'), true);
  // The email above has no MAIL_FROM: a student's login goes only where it can arrive.
  assert.deepEqual(studentLoginChannels(), ['whatsapp']);
  Object.assign(config.whatsapp, { token: '' });
  assert.equal(channelReady('whatsapp'), false);
  assert.match(transportFor('whatsapp').notReady, /WHATSAPP_TOKEN isn't set/);
  Object.assign(config.whatsapp, { ...meta, provider: 'other' });
  assert.equal(channelReady('whatsapp'), false);

  // The same words, once, when the server starts.
  const { channelsAtStart } = await import('../services/transport.js');
  assert.deepEqual(channelsAtStart().slice(0, 3), [
    "Messages by email: Not sent: MAIL_FROM isn't set on the server yet.",
    `Messages by whatsapp: Not sent: WHATSAPP_PROVIDER is "other", which isn't one we know.`,
    'Messages by in_app: set up.',
  ]);
});

// ---- The in-app channel (app #98, AD-20) ------------------------------------

test('an in-app message saves an inbox entry linked to its log row, and the log says sent', async (t) => {
  const savedKey = config.fcm.serviceAccount;
  t.after(() => (config.fcm.serviceAccount = savedKey));
  config.fcm.serviceAccount = ''; // no FCM key: the push is skipped
  const inbox = [];
  const tokensAsked = [];
  t.mock.method(inboxStore, 'add', async (entry) => inbox.push(entry));
  t.mock.method(inboxStore, 'deviceTokens', async (id) => tokensAsked.push(id) && []);

  assert.equal(channelReady('in_app'), true);
  const result = await sendMessage({
    channel: 'in_app',
    studentId: 12,
    academyId: 3,
    subject: 'Weekly 14: a test for Asha',
    text: 'Hello',
    trigger: 'assessment_sent',
    about: 'Weekly 14',
  });
  assert.equal(result.status, 'sent');
  assert.equal(logs[0].channel, 'in_app');
  assert.equal(logs[0].recipient, 'Student app');
  assert.equal(logs[0].subject, 'Weekly 14: a test for Asha');
  assert.equal(logs[0].about, 'Weekly 14');
  assert.deepEqual(inbox, [{ logId: 1, studentId: 12, academyId: 3 }]);
  assert.deepEqual(tokensAsked, [], 'no key, so no push is tried');
});

test('an in-app message with no student is skipped, like a message with no address', async () => {
  const result = await sendMessage({ channel: 'in_app', text: 'Hi', trigger: 'assessment_sent' });
  assert.equal(result.status, 'skipped');
  assert.equal(logs.length, 0);
});

test('with an FCM key and a device token, a push that fails never fails the message', async (t) => {
  const savedKey = config.fcm.serviceAccount;
  t.after(() => (config.fcm.serviceAccount = savedKey));
  config.fcm.serviceAccount = JSON.stringify(testServiceAccount());
  t.mock.method(inboxStore, 'add', async () => {});
  t.mock.method(inboxStore, 'deviceTokens', async () => ['phone-token-1']);
  const fetch = t.mock.method(globalThis, 'fetch', async () => {
    throw new Error('network down');
  });
  t.mock.method(console, 'error', () => {});

  const result = await sendMessage({
    channel: 'in_app',
    studentId: 12,
    academyId: 3,
    subject: 'S',
    text: 'T',
    trigger: 'assessment_reminder',
  });
  assert.equal(result.status, 'sent');
  assert.equal(fetch.mock.callCount() > 0, true, 'the push was tried');
});

test('if the inbox entry cannot be saved, the in-app message is logged as failed', async (t) => {
  t.mock.method(inboxStore, 'add', async () => {
    throw new Error('inbox down');
  });
  t.mock.method(console, 'error', () => {});
  const result = await sendMessage({
    channel: 'in_app',
    studentId: 1,
    text: 'T',
    trigger: 'assessment_sent',
  });
  assert.equal(result.status, 'failed');
  assert.equal(logs[0].status, 'failed');
});

test('the Student login channels never include in-app', () => {
  assert.deepEqual(channelsInput(['email', 'whatsapp']), ['email', 'whatsapp']);
  assert.throws(() => channelsInput(['in_app']));
});

test('the FCM adapter signs in with the service account, then sends one push per device token', async () => {
  const account = testServiceAccount();
  const calls = [];
  const fetch = async (url, options) => {
    calls.push({ url, options });
    if (url === account.token_uri)
      return { ok: true, json: async () => ({ access_token: 'tok', expires_in: 3600 }) };
    return { ok: true, json: async () => ({ name: 'projects/p/messages/1' }) };
  };
  const push = fcmAdapter({ serviceAccount: account, fetch, now: () => 1_700_000_000_000 });
  await push({ tokens: ['a', 'b'], title: 'Weekly 14', body: 'Hello', data: { logId: '9' } });

  assert.equal(calls.length, 3, 'one sign-in, two pushes');
  const signIn = new URLSearchParams(calls[0].options.body);
  assert.equal(signIn.get('grant_type'), 'urn:ietf:params:oauth:grant-type:jwt-bearer');
  const [, claims] = signIn.get('assertion').split('.');
  const claim = JSON.parse(Buffer.from(claims, 'base64url').toString());
  assert.equal(claim.iss, account.client_email);
  assert.equal(claim.scope, 'https://www.googleapis.com/auth/firebase.messaging');
  assert.equal(calls[1].url, 'https://fcm.googleapis.com/v1/projects/test-project/messages:send');
  assert.equal(calls[1].options.headers.Authorization, 'Bearer tok');
  assert.deepEqual(JSON.parse(calls[1].options.body), {
    message: {
      token: 'a',
      notification: { title: 'Weekly 14', body: 'Hello' },
      android: { priority: 'high' },
      data: { logId: '9' },
    },
  });

  await push({ tokens: ['c'], title: 'T', body: 'B' });
  assert.equal(calls.length, 4, 'the sign-in is kept until it expires');
});

test('an FCM key that is not valid JSON counts as no key', () => {
  assert.equal(parseServiceAccount(''), null);
  assert.equal(parseServiceAccount('not json'), null);
  assert.equal(parseServiceAccount('{"project_id":"p"}'), null, 'needs the email and private key too');
});

/** A made-up service account with a real (throwaway) RSA key, so signing works. */
function testServiceAccount() {
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  return {
    project_id: 'test-project',
    client_email: 'push@test-project.iam.gserviceaccount.com',
    private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }),
    token_uri: 'https://oauth2.googleapis.com/token',
  };
}
