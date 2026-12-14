// AOS26: tests for real email and WhatsApp sending.
// fetch is replaced with a fake, so nothing ever leaves this computer and no
// real person gets a message. The keys here are made-up test words.

import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';

import { createApp } from '../app.js';
import { signToken } from '../middlewares/auth.js';
import { sessionLookups } from '../services/session.service.js';
import { config } from '../config/env.js';
import { notificationStore } from '../models/notification.model.js';
import { sendMessage } from '../services/messaging.service.js';
import { sendLogin } from '../services/login.service.js';
import { parseFrom, smtp } from '../services/mail.service.js';
import { whatsappNumber } from '../services/whatsapp.service.js';

const saved = {
  mailProvider: config.mailProvider,
  mail: { ...config.mail },
  whatsapp: { ...config.whatsapp },
};
const realFetch = globalThis.fetch;
const realCreateTransport = smtp.createTransport;
const realNotificationStore = { ...notificationStore };
const realOwnerLookup = sessionLookups.owner;
let calls; // every fetch the code made
let logs; // every message-log row
let reply; // what the fake fetch answers

beforeEach(() => {
  calls = [];
  logs = [];
  reply = { ok: true, status: 200, json: async () => ({ id: 'fake' }) };
  globalThis.fetch = async (url, options) => {
    calls.push({ url, options, body: JSON.parse(options.body), headers: options.headers });
    return reply;
  };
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
  globalThis.fetch = realFetch;
  smtp.createTransport = realCreateTransport;
  Object.assign(notificationStore, realNotificationStore);
  sessionLookups.owner = realOwnerLookup;
  config.mailProvider = saved.mailProvider;
  Object.assign(config.mail, saved.mail);
  Object.assign(config.whatsapp, saved.whatsapp);
});

const login = { username: 'sunrise-academy', password: 'Secret123abc' };
const who = {
  greeting: 'Priya',
  label: 'Sunrise Academy',
  email: 'owner@example.com',
  whatsapp: '98765 43210',
  academyId: 7,
};

test('with no providers set, nothing is sent and the log says "not sent"', async () => {
  config.mailProvider = 'log';
  config.whatsapp.provider = 'none';
  const results = await sendLogin(who, login, ['email', 'whatsapp']);
  assert.equal(calls.length, 0);
  assert.deepEqual(
    results.map((r) => r.status),
    ['failed', 'failed'],
  );
  assert.match(results[0].error, /no email provider/);
  assert.match(results[1].error, /WhatsApp isn't set up/);
});

test('Resend: the login email goes to the right address with the key from settings', async () => {
  config.mailProvider = 'resend';
  Object.assign(config.mail, { resendApiKey: 'test-key', from: 'Markitech <login@example.com>' });
  const [result] = await sendLogin(who, login, ['email']);
  assert.equal(result.status, 'sent');
  assert.equal(calls[0].url, 'https://api.resend.com/emails');
  assert.equal(calls[0].headers.Authorization, 'Bearer test-key');
  assert.deepEqual(calls[0].body.to, ['owner@example.com']);
  assert.equal(calls[0].body.from, 'Markitech <login@example.com>');
  assert.match(calls[0].body.text, /Username: sunrise-academy/);
  assert.equal(logs[0].status, 'sent');
  // The password is never written to the message log.
  assert.ok(!JSON.stringify(logs).includes(login.password));
});

test('Brevo: sender is split into name and address', async () => {
  config.mailProvider = 'brevo';
  Object.assign(config.mail, { brevoApiKey: 'test-key', from: 'Markitech <login@example.com>' });
  const [result] = await sendLogin(who, login, ['email']);
  assert.equal(result.status, 'sent');
  assert.equal(calls[0].url, 'https://api.brevo.com/v3/smtp/email');
  assert.equal(calls[0].headers['api-key'], 'test-key');
  assert.deepEqual(calls[0].body.sender, { name: 'Markitech', email: 'login@example.com' });
  assert.deepEqual(calls[0].body.to, [{ email: 'owner@example.com' }]);
});

test('SMTP: logs in with the settings and sends from MAIL_FROM', async () => {
  config.mailProvider = 'smtp';
  Object.assign(config.mail, {
    from: 'Markitech <login@example.com>',
    smtp: { host: 'smtp.example.com', port: 587, user: 'login@example.com', pass: 'test-pass' },
  });
  const sent = [];
  let options;
  smtp.createTransport = (o) => {
    options = o;
    return { sendMail: async (mail) => sent.push(mail) };
  };
  const [result] = await sendLogin(who, login, ['email']);
  assert.equal(result.status, 'sent');
  assert.equal(options.host, 'smtp.example.com');
  assert.equal(options.secure, false); // port 587 upgrades with STARTTLS
  assert.deepEqual(options.auth, { user: 'login@example.com', pass: 'test-pass' });
  assert.equal(sent[0].to, 'owner@example.com');
  assert.equal(sent[0].from, 'Markitech <login@example.com>');
  assert.match(sent[0].text, /Username: sunrise-academy/);
});

test('SMTP: a wrong password is logged as failed with the reason', async () => {
  config.mailProvider = 'smtp';
  Object.assign(config.mail, {
    from: 'login@example.com',
    smtp: { host: 'smtp.example.com', port: 587, user: 'login@example.com', pass: 'wrong' },
  });
  smtp.createTransport = () => ({
    sendMail: async () => {
      throw new Error('Invalid login');
    },
  });
  const result = await sendMessage({
    channel: 'email',
    to: 'a@example.com',
    subject: 'Hi',
    text: 'Hi',
    trigger: 't',
  });
  assert.equal(result.status, 'failed');
  assert.match(result.error, /SMTP refused the email: Invalid login/);
});

test('a missing key is logged as failed with a clear reason, not sent', async () => {
  config.mailProvider = 'resend';
  Object.assign(config.mail, { resendApiKey: '', from: 'login@example.com' });
  const result = await sendMessage({
    channel: 'email',
    to: 'a@example.com',
    subject: 'Hi',
    text: 'Hi',
    trigger: 't',
  });
  assert.equal(calls.length, 0);
  assert.equal(result.status, 'failed');
  assert.match(result.error, /RESEND_API_KEY is empty/);
});

test('a provider refusal is logged as failed with its reason', async () => {
  config.mailProvider = 'resend';
  Object.assign(config.mail, { resendApiKey: 'test-key', from: 'login@example.com' });
  reply = { ok: false, status: 403, json: async () => ({ message: 'Domain not verified' }) };
  const result = await sendMessage({
    channel: 'email',
    to: 'a@example.com',
    subject: 'Hi',
    text: 'Hi',
    trigger: 't',
  });
  assert.equal(result.status, 'failed');
  assert.match(result.error, /HTTP 403\): Domain not verified/);
  assert.equal(logs[0].status, 'failed');
});

test('WhatsApp (Meta): login goes as the approved template with username and password', async () => {
  Object.assign(config.whatsapp, {
    provider: 'meta',
    token: 'test-token',
    phoneNumberId: '12345',
    apiVersion: 'v21.0',
    loginTemplate: 'login_details',
  });
  const [result] = await sendLogin(who, login, ['whatsapp']);
  assert.equal(result.status, 'sent');
  assert.equal(calls[0].url, 'https://graph.facebook.com/v21.0/12345/messages');
  assert.equal(calls[0].headers.Authorization, 'Bearer test-token');
  const body = calls[0].body;
  assert.equal(body.to, '919876543210');
  assert.equal(body.type, 'template');
  assert.equal(body.template.name, 'login_details');
  assert.deepEqual(
    body.template.components[0].parameters.map((p) => p.text),
    ['Sunrise Academy', 'sunrise-academy', 'Secret123abc'],
  );
  assert.ok(!JSON.stringify(logs).includes(login.password));
});

test('WhatsApp (Meta) with no template falls back to plain text', async () => {
  Object.assign(config.whatsapp, { provider: 'meta', token: 't', phoneNumberId: '1', loginTemplate: '' });
  await sendLogin(who, login, ['whatsapp']);
  assert.equal(calls[0].body.type, 'text');
  assert.match(calls[0].body.text.body, /Username: sunrise-academy/);
});

test('WhatsApp (Meta) with no token is not sent', async () => {
  Object.assign(config.whatsapp, { provider: 'meta', token: '', phoneNumberId: '' });
  const [result] = await sendLogin(who, login, ['whatsapp']);
  assert.equal(calls.length, 0);
  assert.equal(result.status, 'failed');
  assert.match(result.error, /WHATSAPP_TOKEN/);
});

test('Student login email and WhatsApp message instruct changing password in the Student app', async () => {
  config.mailProvider = 'resend';
  Object.assign(config.mail, { resendApiKey: 'test-key', from: 'Markitech <login@example.com>' });
  Object.assign(config.whatsapp, { provider: 'meta', token: 't', phoneNumberId: '1', loginTemplate: '' });

  const studentWho = {
    greeting: 'Ravi',
    label: 'Asha (Sunrise Academy)',
    email: 'asha@example.com',
    whatsapp: '9876543210',
    academyId: 7,
    studentId: 42,
  };
  const studentLogin = { username: 'AB10042', password: 'Secret123abc' };

  const results = await sendLogin(studentWho, studentLogin, ['email', 'whatsapp']);
  assert.deepEqual(
    results.map((r) => r.status),
    ['sent', 'sent'],
  );
  assert.match(calls[0].body.text, /change your password after logging into the Student app/i);
  assert.match(calls[1].body.text.body, /change your password after logging into the Student app/i);
  assert.ok(!JSON.stringify(logs).includes(studentLogin.password));

  // Academy login emails do not mention the Student app.
  await sendLogin(who, login, ['email']);
  assert.doesNotMatch(calls[2].body.text, /Student app/);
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

test('POST /api/owner/messages/:id/resend updates recipient email and resends failed message', async () => {
  sessionLookups.owner = async (id) => (id === 1 ? new Date('2026-01-01T00:00:00Z') : undefined);
  const token = signToken({ sub: 1, role: 'owner' });
  const app = createApp();
  config.mailProvider = 'resend';
  Object.assign(config.mail, { resendApiKey: 'test-key', from: 'Markitech <login@example.com>' });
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
  });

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
  });
  assert.equal(logs[0].recipient, 'fixed@example.com');
  assert.equal(logs[0].status, 'sent');
  assert.deepEqual(calls[0].body.to, ['fixed@example.com']);
});

test('POST /api/owner/messages/:id/resend rejects invalid email without changing log or sending', async () => {
  sessionLookups.owner = async (id) => (id === 1 ? new Date('2026-01-01T00:00:00Z') : undefined);
  const token = signToken({ sub: 1, role: 'owner' });
  const app = createApp();
  config.mailProvider = 'resend';
  Object.assign(config.mail, { resendApiKey: 'test-key', from: 'Markitech <login@example.com>' });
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
  });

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
  assert.equal(calls.length, 0);
});

test('POST /api/owner/messages/:id/resend blocks login_details without body even if recipient is given', async () => {
  sessionLookups.owner = async (id) => (id === 1 ? new Date('2026-01-01T00:00:00Z') : undefined);
  const token = signToken({ sub: 1, role: 'owner' });
  const app = createApp();
  logs.push({
    id: 1,
    academy_id: 7,
    student_id: null,
    trigger: 'login_details',
    channel: 'email',
    recipient: 'typo@example.com',
    subject: 'Your Abacus Online login',
    body: null,
    status: 'failed',
    error: 'Mailbox not found',
  });

  const res = await request(app)
    .post('/api/owner/messages/1/resend')
    .set('Authorization', `Bearer ${token}`)
    .send({ recipient: 'fixed@example.com' });
  assert.equal(res.status, 409);
  assert.equal(res.body.error.code, 'CANT_RESEND');
  assert.equal(logs[0].recipient, 'typo@example.com');
  assert.equal(calls.length, 0);
});

test('POST /api/owner/messages/:id/resend rejects recipient edit on whatsapp messages', async () => {
  sessionLookups.owner = async (id) => (id === 1 ? new Date('2026-01-01T00:00:00Z') : undefined);
  const token = signToken({ sub: 1, role: 'owner' });
  const app = createApp();
  logs.push({
    id: 1,
    academy_id: 7,
    student_id: null,
    trigger: 'owner_message',
    channel: 'whatsapp',
    recipient: '9876543210',
    subject: null,
    body: 'Please renew.',
    status: 'failed',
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
