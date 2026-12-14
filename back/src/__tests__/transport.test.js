// AOS26: the Message transport seam with the in-memory transport (spec #55, ticket #58, D-73).
// No provider, no fetch and no database: the message log is a list in memory.

import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';

import { config } from '../config/env.js';
import { notificationStore } from '../models/notification.model.js';
import { channelReady, resendMessage, sendMessage } from '../services/messaging.service.js';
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
  assert.equal(transportFor('email').ready, true);
  assert.throws(() => transportFor('fax'), /Unknown message channel/);
});
