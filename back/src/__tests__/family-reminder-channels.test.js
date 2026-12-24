// AOS26: which channel each family message goes on (Academy app #99, AD-20).
// Every reminder to a family goes in-app; only the Student login still goes
// by email and WhatsApp. (Assessment sent and Remind are covered in
// academy-send-assessment.test.js, promotion in academy-promote.test.js.)
// Messages go to memory transports here; nothing is sent.

import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { notificationStore } from '../models/notification.model.js';
import { memoryTransport, useTransports } from '../services/transport.js';
import { sendCompetitionExamDetails } from '../services/competition.messages.js';
import { sendLogin } from '../services/login.service.js';

let logged;
let mail;
let whatsapp;
let inApp;

Object.assign(notificationStore, {
  start: async (entry) => {
    logged.push(entry);
    return logged.length;
  },
  finish: async () => {},
});

beforeEach(() => {
  logged = [];
  mail = memoryTransport();
  whatsapp = memoryTransport();
  inApp = memoryTransport();
  useTransports({ email: mail, whatsapp, in_app: inApp });
});

test('competition registration and slot details go in-app only', async () => {
  await sendCompetitionExamDetails(
    { id: 7, name: 'Winter Cup', exam_opens_at: '2027-01-20T04:30:00Z' },
    {
      id: 70,
      academy_id: 1,
      student_id: 11,
      student_name: 'Anu',
      student_email: 'anu@test.local',
      student_whatsapp: '9876543210',
      slot: 10,
    },
  );
  assert.deepEqual(
    logged.map((m) => [m.trigger, m.channel, m.studentId]),
    [['competition_exam_details', 'in_app', 11]],
  );
  assert.equal(logged[0].about, 'Winter Cup');
  assert.equal(mail.sent.length, 0, 'no email even with an address on file');
  assert.equal(whatsapp.sent.length, 0, 'no WhatsApp even with a number on file');
  assert.equal(inApp.sent.length, 1);
});

test('the Student login still goes by email and WhatsApp', async () => {
  await sendLogin(
    {
      greeting: 'Ravi',
      label: 'Anu (Sri Abacus)',
      email: 'anu@test.local',
      whatsapp: '9876543210',
      academyId: 1,
      studentId: 11,
    },
    { username: 'anu01', password: 'secret-pass' },
    ['email', 'whatsapp'],
  );
  assert.deepEqual(
    logged.map((m) => [m.trigger, m.channel]),
    [
      ['login_details', 'email'],
      ['login_details', 'whatsapp'],
    ],
  );
  assert.equal(inApp.sent.length, 0, 'a password never goes to the inbox');
});
