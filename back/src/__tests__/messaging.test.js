// AOS26: tests for email and WhatsApp messages (D-73, ticket #58).
// Messages go through the in-memory transport (useTransports), and each
// provider adapter is given a stand-in fetch or SMTP transport, so nothing
// ever leaves this computer and nothing global is patched. The keys here are
// made-up test words.

import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';

import { createApp } from '../app.js';
import { signToken } from '../middlewares/auth.js';
import { sessionLookups } from '../services/session.service.js';
import { config } from '../config/env.js';
import { notificationStore } from '../models/notification.model.js';
import { sendMessage } from '../services/messaging.service.js';
import { sendLogin, studentLoginChannels } from '../services/login.service.js';
import { emailAdapters, parseFrom } from '../services/mail.service.js';
import { metaAdapter, metaBody, whatsappNumber } from '../services/whatsapp.service.js';
import { memoryTransport, useTransports } from '../services/transport.js';

const saved = {
  mailProvider: config.mailProvider,
  whatsapp: { ...config.whatsapp },
  studentApp: { ...config.studentApp },
};
const realNotificationStore = { ...notificationStore };
const realOwnerLookup = sessionLookups.owner;
let logs; // every message-log row
let undo = () => {};

/** A stand-in fetch that keeps each request and answers with `reply`. */
function fakeFetch(reply = { ok: true, status: 200, json: async () => ({ id: 'fake' }) }) {
  const calls = [];
  const fetch = async (url, options) => {
    calls.push({ url, headers: options.headers, body: JSON.parse(options.body) });
    return reply;
  };
  return { fetch, calls };
}

const message = { to: 'owner@example.com', subject: 'Hi', text: 'Hello there' };

beforeEach(() => {
  logs = [];
  Object.assign(notificationStore, {
    start: async (entry) => {
      logs.push({ id: logs.length + 1, status: 'sending', ...entry });
      return logs.length;
    },
    finish: async (id, result) => Object.assign(logs[id - 1], result),
    findById: async (id) => logs.find((r) => r.id === Number(id)),
    startAgain: async (id, recipient) => {
      const row = logs.find((r) => r.id === Number(id) && r.status === 'failed');
      if (!row) return false;
      row.status = 'sending';
      row.error = null;
      if (recipient) row.recipient = recipient;
      return true;
    },
  });
});

afterEach(() => {
  undo();
  undo = () => {};
  Object.assign(notificationStore, realNotificationStore);
  sessionLookups.owner = realOwnerLookup;
  config.mailProvider = saved.mailProvider;
  Object.assign(config.whatsapp, saved.whatsapp);
  Object.assign(config.studentApp, saved.studentApp);
});

const login = { username: 'sunrise-academy', password: 'Secret123abc' };
const who = {
  greeting: 'Priya',
  label: 'Sunrise Academy',
  email: 'owner@example.com',
  whatsapp: '98765 43210',
  academyId: 7,
};

// ---- messages through the transports ------------------------------------

test('with no providers set, nothing is sent and the log says "not sent"', async (t) => {
  config.mailProvider = 'log';
  config.whatsapp.provider = 'none';
  t.mock.method(console, 'log', () => {}); // the log adapter prints the email
  const results = await sendLogin(who, login, ['email', 'whatsapp']);
  assert.deepEqual(
    results.map((r) => r.status),
    ['failed', 'failed'],
  );
  assert.match(results[0].error, /no email provider/);
  assert.match(results[1].error, /WhatsApp isn't set up/);
});

test("a student's login goes on every channel that is set up; with none, by email (D-93)", () => {
  const on = () => memoryTransport();
  const off = () => memoryTransport({ ready: false });
  for (const [transports, channels] of [
    [{ email: off(), whatsapp: on() }, ['whatsapp']],
    [{ email: on(), whatsapp: on() }, ['email', 'whatsapp']],
    [{ email: on(), whatsapp: off() }, ['email']],
    [{ email: off(), whatsapp: off() }, ['email']],
  ]) {
    undo = useTransports(transports);
    assert.deepEqual(studentLoginChannels(), channels);
  }
});

test('the login email goes to the right address, and its password is never logged', async () => {
  const email = memoryTransport();
  undo = useTransports({ email });
  const [result] = await sendLogin(who, login, ['email']);
  assert.equal(result.status, 'sent');
  assert.equal(email.sent[0].to, 'owner@example.com');
  assert.match(email.sent[0].text, /Username: sunrise-academy/);
  assert.deepEqual(email.sent[0].secrets, [login.password]);
  assert.equal(logs[0].status, 'sent');
  assert.ok(!JSON.stringify(logs).includes(login.password));
});

test('the WhatsApp login carries the template with who it is for, username and password', async () => {
  config.whatsapp.loginTemplate = 'login_details';
  const whatsapp = memoryTransport();
  undo = useTransports({ whatsapp });
  const [result] = await sendLogin(who, login, ['whatsapp']);
  assert.equal(result.status, 'sent');
  assert.equal(whatsapp.sent[0].to, '98765 43210');
  assert.deepEqual(whatsapp.sent[0].whatsappTemplate, {
    name: 'login_details',
    params: ['Sunrise Academy', 'sunrise-academy', 'Secret123abc'],
  });
  assert.ok(!JSON.stringify(logs).includes(login.password));
});

test('a provider refusal is logged as failed with its reason', async () => {
  undo = useTransports({
    email: memoryTransport({ fail: 'Resend refused the email (HTTP 403): Domain not verified' }),
  });
  const result = await sendMessage({ channel: 'email', ...message, trigger: 't' });
  assert.equal(result.status, 'failed');
  assert.match(result.error, /HTTP 403\): Domain not verified/);
  assert.equal(logs[0].status, 'failed');
});

// Review of 31 Dec 2026, card 23: one hanging email held up every reminder after it.
for (const channel of ['email', 'whatsapp']) {
  test(`${channel}: a provider that never answers counts as failed`, { timeout: 5000 }, async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    let ended = false;
    const send = ({ signal }) => {
      signal?.addEventListener('abort', () => (ended = true));
      return new Promise(() => {});
    };
    undo = useTransports({ [channel]: { ready: true, notReady: '', send } });
    const sending = sendMessage({ channel, ...message, trigger: 't' });
    await new Promise((done) => setImmediate(done)); // the log row is written first
    t.mock.timers.tick(20_000);
    const result = await sending;
    assert.equal(result.status, 'failed');
    assert.match(result.error, /no answer from the provider in 20 seconds/);
    assert.equal(logs[0].status, 'failed', 'so it is tried again');
    assert.ok(ended, 'the call itself is ended');
  });
}

const studentWho = {
  greeting: 'Ravi',
  label: 'Asha (Sunrise Academy)',
  email: 'asha@example.com',
  whatsapp: '9876543210',
  academyId: 7,
  studentId: 42,
};
const studentLogin = { username: 'AB10042', password: 'Secret123abc' };

test('the Student login message says where to get the app, on both channels', async () => {
  const email = memoryTransport();
  const whatsapp = memoryTransport();
  undo = useTransports({ email, whatsapp });
  Object.assign(config.whatsapp, { loginTemplate: 'login', studentLoginTemplate: 'student_login' });
  config.studentApp.downloadUrl = 'https://example.com/student-app';

  await sendLogin(studentWho, studentLogin, ['email', 'whatsapp']);
  for (const { text } of [email.sent[0], whatsapp.sent[0]]) {
    assert.match(text, /^Get the Student app: https:\/\/example\.com\/student-app$/m);
  }
  assert.deepEqual(whatsapp.sent[0].whatsappTemplate, {
    name: 'student_login',
    params: ['Asha (Sunrise Academy)', 'AB10042', 'Secret123abc', 'https://example.com/student-app'],
  });

  // An academy has its own app and its own template.
  await sendLogin(who, login, ['email', 'whatsapp']);
  assert.doesNotMatch(email.sent[1].text, /student-app/);
  assert.equal(whatsapp.sent[1].whatsappTemplate.name, 'login');
  assert.equal(whatsapp.sent[1].whatsappTemplate.params.length, 3);
});

test('no link before the app can be downloaded, and the old template until Meta approves the new one', async () => {
  const whatsapp = memoryTransport();
  undo = useTransports({ whatsapp });
  Object.assign(config.whatsapp, { loginTemplate: 'login', studentLoginTemplate: 'student_login' });
  config.studentApp.downloadUrl = '';
  await sendLogin(studentWho, studentLogin, ['whatsapp']);
  assert.doesNotMatch(whatsapp.sent[0].text, /Get the Student app/);
  assert.equal(whatsapp.sent[0].whatsappTemplate.name, 'login');

  config.studentApp.downloadUrl = 'https://example.com/student-app';
  config.whatsapp.studentLoginTemplate = '';
  await sendLogin(studentWho, studentLogin, ['whatsapp']);
  // Meta refuses a template with a gap too many, so nobody would get a login.
  assert.deepEqual(whatsapp.sent[1].whatsappTemplate, {
    name: 'login',
    params: ['Asha (Sunrise Academy)', 'AB10042', 'Secret123abc'],
  });
});

test('Student login email and WhatsApp message never ask to change the password', async () => {
  const email = memoryTransport();
  const whatsapp = memoryTransport();
  undo = useTransports({ email, whatsapp });

  const results = await sendLogin(studentWho, studentLogin, ['email', 'whatsapp']);
  assert.deepEqual(
    results.map((r) => r.status),
    ['sent', 'sent'],
  );
  assert.doesNotMatch(email.sent[0].text, /change your password/i);
  assert.doesNotMatch(whatsapp.sent[0].text, /change your password/i);
  assert.ok(!JSON.stringify(logs).includes(studentLogin.password));

  // Academy login emails do not mention the Student app.
  await sendLogin(who, login, ['email']);
  assert.doesNotMatch(email.sent[1].text, /Student app/);
});

// ---- email adapters, each with a stand-in fetch or SMTP transport -------

test('log adapter: prints the email with its secrets hidden, and sends nothing', async (t) => {
  const printed = t.mock.method(console, 'log', () => {});
  const { fetch, calls } = fakeFetch();
  await emailAdapters({ settings: {}, fetch }).log({
    ...message,
    text: `Password: ${login.password}`,
    secrets: [login.password],
  });
  assert.equal(calls.length, 0);
  const out = printed.mock.calls[0].arguments[0];
  assert.match(out, /To: owner@example.com/);
  assert.match(out, /Password: \[hidden in log\]/);
  assert.ok(!out.includes(login.password));
});

test('Resend adapter: posts the email with the key from settings', async () => {
  const { fetch, calls } = fakeFetch();
  const settings = { resendApiKey: 'test-key', from: 'Markitech <login@example.com>' };
  await emailAdapters({ settings, fetch }).resend(message);
  assert.equal(calls[0].url, 'https://api.resend.com/emails');
  assert.equal(calls[0].headers.Authorization, 'Bearer test-key');
  assert.deepEqual(calls[0].body, {
    from: 'Markitech <login@example.com>',
    to: ['owner@example.com'],
    subject: 'Hi',
    text: 'Hello there',
  });
});

test('Resend adapter: a missing key fails with a clear reason and calls nothing', async () => {
  const { fetch, calls } = fakeFetch();
  const settings = { resendApiKey: '', from: 'login@example.com' };
  await assert.rejects(emailAdapters({ settings, fetch }).resend(message), /RESEND_API_KEY is empty/);
  assert.equal(calls.length, 0);
});

test('Resend adapter: a refusal gives the status and the reason', async () => {
  const { fetch } = fakeFetch({
    ok: false,
    status: 403,
    json: async () => ({ message: 'Domain not verified' }),
  });
  const settings = { resendApiKey: 'test-key', from: 'login@example.com' };
  await assert.rejects(
    emailAdapters({ settings, fetch }).resend(message),
    /Resend refused the email \(HTTP 403\): Domain not verified/,
  );
});

test('Brevo adapter: sender is split into name and address', async () => {
  const { fetch, calls } = fakeFetch();
  const settings = { brevoApiKey: 'test-key', from: 'Markitech <login@example.com>' };
  await emailAdapters({ settings, fetch }).brevo(message);
  assert.equal(calls[0].url, 'https://api.brevo.com/v3/smtp/email');
  assert.equal(calls[0].headers['api-key'], 'test-key');
  assert.deepEqual(calls[0].body, {
    sender: { name: 'Markitech', email: 'login@example.com' },
    to: [{ email: 'owner@example.com' }],
    subject: 'Hi',
    textContent: 'Hello there',
  });
});

test('SMTP adapter: logs in with the settings and sends from MAIL_FROM', async () => {
  const sent = [];
  let options;
  const createTransport = (o) => {
    options = o;
    return { sendMail: async (mail) => sent.push(mail) };
  };
  const settings = {
    from: 'Markitech <login@example.com>',
    smtp: { host: 'smtp.example.com', port: 587, user: 'login@example.com', pass: 'test-pass' },
  };
  await emailAdapters({ settings, createTransport }).smtp(message);
  assert.equal(options.host, 'smtp.example.com');
  assert.equal(options.secure, false); // port 587 upgrades with STARTTLS
  assert.deepEqual(options.auth, { user: 'login@example.com', pass: 'test-pass' });
  assert.equal(sent[0].to, 'owner@example.com');
  assert.equal(sent[0].from, 'Markitech <login@example.com>');
  assert.equal(sent[0].text, 'Hello there');
});

test('SMTP adapter: a wrong password fails with the reason', async () => {
  const createTransport = () => ({
    sendMail: async () => {
      throw new Error('Invalid login');
    },
  });
  const settings = {
    from: 'login@example.com',
    smtp: { host: 'smtp.example.com', port: 587, user: 'login@example.com', pass: 'wrong' },
  };
  await assert.rejects(
    emailAdapters({ settings, createTransport }).smtp(message),
    /SMTP refused the email: Invalid login/,
  );
});

// ---- WhatsApp (Meta) adapter, with a stand-in fetch ---------------------

const meta = {
  provider: 'meta',
  token: 'test-token',
  phoneNumberId: '12345',
  apiVersion: 'v21.0',
  countryCode: '91',
  templateLanguage: 'en',
};

test('Meta adapter: a template message goes with its values in order', async () => {
  const { fetch, calls } = fakeFetch();
  await metaAdapter({ settings: meta, fetch })({
    to: '98765 43210',
    text: 'Hello',
    template: { name: 'login_details', params: ['Sunrise Academy', 'sunrise-academy', 'Secret123abc'] },
  });
  assert.equal(calls[0].url, 'https://graph.facebook.com/v21.0/12345/messages');
  assert.equal(calls[0].headers.Authorization, 'Bearer test-token');
  const body = calls[0].body;
  assert.equal(body.to, '919876543210');
  assert.equal(body.type, 'template');
  assert.equal(body.template.name, 'login_details');
  assert.equal(body.template.language.code, 'en');
  assert.deepEqual(
    body.template.components[0].parameters.map((p) => p.text),
    ['Sunrise Academy', 'sunrise-academy', 'Secret123abc'],
  );
});

test('Meta adapter: with no template it falls back to plain text', () => {
  const body = metaBody({ to: '9876543210', text: 'Username: sunrise-academy' }, meta);
  assert.equal(body.type, 'text');
  assert.equal(body.text.body, 'Username: sunrise-academy');
});

test('Meta adapter: a test template replaces every message, with no gaps', () => {
  const body = metaBody(
    { to: '9876543210', text: 'x', template: { name: 'aos_login', params: ['a', 'b', 'c'] } },
    { ...meta, testTemplate: 'hello_world' },
  );
  assert.deepEqual(body.template, { name: 'hello_world', language: { code: 'en_US' } });
});

test('Meta adapter: with no token nothing is called', async () => {
  const { fetch, calls } = fakeFetch();
  await assert.rejects(
    metaAdapter({ settings: { ...meta, token: '', phoneNumberId: '' }, fetch })({ to: '1', text: 'x' }),
    /WHATSAPP_TOKEN/,
  );
  assert.equal(calls.length, 0);
});

test('Meta adapter: a refusal gives the status and the reason', async () => {
  const { fetch } = fakeFetch({
    ok: false,
    status: 400,
    json: async () => ({ error: { message: 'Template not approved' } }),
  });
  await assert.rejects(
    metaAdapter({ settings: meta, fetch })({ to: '9876543210', text: 'x' }),
    /WhatsApp refused the message \(HTTP 400\): Template not approved/,
  );
});

test('phone numbers are put in WhatsApp format', () => {
  assert.equal(whatsappNumber('98765 43210', '91'), '919876543210');
  assert.equal(whatsappNumber('+91 98765-43210', '91'), '919876543210');
  assert.equal(whatsappNumber('098765 43210', '91'), '919876543210');
});

test('sender text is split for Brevo', () => {
  assert.deepEqual(parseFrom('Markitech <a@b.in>'), { name: 'Markitech', email: 'a@b.in' });
  assert.deepEqual(parseFrom('a@b.in'), { email: 'a@b.in' });
});

// ---- Resend a failed message from the message log -----------------------

function ownerApp() {
  sessionLookups.owner = async (id) => (id === 1 ? new Date('2026-01-01T00:00:00Z') : undefined);
  return { app: createApp(), token: signToken({ sub: 1, role: 'owner' }) };
}

function failedRow(overrides) {
  logs.push({
    id: 1,
    academy_id: 7,
    student_id: null,
    trigger: 'owner_message',
    channel: 'email',
    recipient: 'typo@example.com',
    subject: 'Payment reminder',
    body: 'Please renew your plan.',
    status: 'failed',
    error: 'Mailbox not found',
    ...overrides,
  });
}

test('POST /api/owner/messages/:id/resend updates recipient email and resends failed message', async () => {
  const { app, token } = ownerApp();
  const email = memoryTransport();
  undo = useTransports({ email });
  failedRow();

  const res = await request(app)
    .post('/api/owner/messages/1/resend')
    .set('Authorization', `Bearer ${token}`)
    .send({ recipient: ' Fixed@Example.com ' });

  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.deepEqual(res.body.sent, {
    channel: 'email',
    to: 'fixed@example.com',
    status: 'sent',
    error: null,
    words: 'Email sent to fixed@example.com.',
  });
  assert.equal(logs[0].recipient, 'fixed@example.com');
  assert.equal(logs[0].status, 'sent');
  assert.equal(email.sent[0].to, 'fixed@example.com');
});

test('POST /api/owner/messages/:id/resend rejects invalid email without changing log or sending', async () => {
  const { app, token } = ownerApp();
  const email = memoryTransport();
  undo = useTransports({ email });
  failedRow();

  const bad = await request(app)
    .post('/api/owner/messages/1/resend')
    .set('Authorization', `Bearer ${token}`)
    .send({ recipient: 'not-an-email' });
  assert.equal(bad.status, 400);
  assert.equal(bad.body.error.code, 'INVALID_EMAIL');
  assert.equal(bad.body.error.field, 'recipient');

  const empty = await request(app)
    .post('/api/owner/messages/1/resend')
    .set('Authorization', `Bearer ${token}`)
    .send({ recipient: '   ' });
  assert.equal(empty.status, 400);
  assert.equal(empty.body.error.code, 'REQUIRED');
  assert.equal(empty.body.error.field, 'recipient');

  assert.equal(logs[0].recipient, 'typo@example.com');
  assert.equal(logs[0].status, 'failed');
  assert.equal(email.sent.length, 0);
});

test('POST /api/owner/messages/:id/resend blocks login_details without body even if recipient is given', async () => {
  const { app, token } = ownerApp();
  const email = memoryTransport();
  undo = useTransports({ email });
  failedRow({ trigger: 'login_details', subject: 'Your Abacus Online login', body: null });

  const res = await request(app)
    .post('/api/owner/messages/1/resend')
    .set('Authorization', `Bearer ${token}`)
    .send({ recipient: 'fixed@example.com' });
  assert.equal(res.status, 409);
  assert.equal(res.body.error.code, 'CANT_RESEND');
  assert.equal(logs[0].recipient, 'typo@example.com');
  assert.equal(email.sent.length, 0);
});

test('POST /api/owner/messages/:id/resend rejects recipient edit on whatsapp messages', async () => {
  const { app, token } = ownerApp();
  failedRow({
    channel: 'whatsapp',
    recipient: '9876543210',
    subject: null,
    body: 'Please renew.',
    error: 'WhatsApp not set up',
  });

  const res = await request(app)
    .post('/api/owner/messages/1/resend')
    .set('Authorization', `Bearer ${token}`)
    .send({ recipient: 'fixed@example.com' });
  assert.equal(res.status, 400);
  assert.equal(res.body.error.field, 'recipient');
  assert.equal(logs[0].recipient, '9876543210');
});
