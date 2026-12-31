// AOS26: Academy app Edit, Send login again and Delete (app ticket #11).
// Pretend stores stand in for Postgres; the real delete rule
// (services/student.lifecycle.js, D-72) and login message run.

import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../app.js';
import { config } from '../config/env.js';
import { signToken } from '../middlewares/auth.js';
import { studentStore } from '../models/student.model.js';
import { academyStudentStore } from '../models/academyStudent.model.js';
import { notificationStore } from '../models/notification.model.js';
import { mailer } from '../services/mail.service.js';
import { sessionLookups } from '../services/session.service.js';
import { memoryTransport, useTransports } from '../services/transport.js';
import { checkPassword } from '../services/password.service.js';
import { AppError } from '../utils/httpError.js';

const realMailProvider = config.mailProvider;
const realMailerSend = mailer.send;

let students;
let history; // id -> { hasAttempts, hasRegistrations }
let mails;
let messageLog;

function row(id, academyId, name, extra = {}) {
  return {
    id,
    academy_id: academyId,
    academy_name: `Academy ${academyId}`,
    name,
    father_name: 'Kumar',
    mother_name: 'Lata',
    parent_phone: '9876543210',
    whatsapp: '9876543210',
    email: `${name.toLowerCase()}.parent@example.com`,
    level: 3,
    status: 'active',
    roll_no: `AB${10000 + id}`,
    login_username: `AB${10000 + id}`,
    has_login: true,
    ...extra,
  };
}

beforeEach(() => {
  students = new Map([
    [1, row(1, 1, 'Anu')],
    [2, row(2, 1, 'Bala')],
    [3, row(3, 2, 'Arun')],
  ]);
  history = {
    1: { hasAttempts: false, hasRegistrations: false },
    2: { hasAttempts: true, hasRegistrations: false },
  };
  mails = [];
  messageLog = [];
  config.mailProvider = 'resend';
  Object.assign(config.mail, { resendApiKey: 'test-key', from: 'login@example.com' });
  mailer.send = async (message) => mails.push(message);
  Object.assign(notificationStore, {
    async start(entry) {
      messageLog.push({ ...entry });
      return messageLog.length;
    },
    async finish(id, result) {
      Object.assign(messageLog[id - 1], result);
    },
  });
});

afterEach(() => {
  config.mailProvider = realMailProvider;
  mailer.send = realMailerSend;
});

Object.assign(studentStore, {
  async findById(id) {
    const s = students.get(Number(id));
    return s && { ...s };
  },
  async update(id, s) {
    Object.assign(students.get(id), {
      name: s.name,
      father_name: s.fatherName,
      mother_name: s.motherName,
      parent_phone: s.parentPhone,
      whatsapp: s.whatsapp,
      email: s.email,
    });
    return { ...students.get(id) };
  },
  async setLogin(id, login) {
    Object.assign(students.get(id), { login_username: login.username, password_hash: login.passwordHash });
  },
  async deleteHistory(id) {
    return history[id] ?? { hasAttempts: false, hasRegistrations: false };
  },
  async remove(id, decide) {
    const decision = decide(await this.deleteHistory(id));
    if (!decision.ok) throw new AppError(409, decision.code, decision.reason);
    students.delete(id);
    return true;
  },
  async results() {
    return [];
  },
  async levelHistory() {
    return [];
  },
  // The archive rules (#92) read these for the student page.
  async archiveFacts(id) {
    return { ...students.get(id), hasOpenAssessments: false, hasOpenRegistrations: false };
  },
  async unarchiveFacts(id) {
    return { status: students.get(id)?.status, used: 1, limit: 100 };
  },
});
academyStudentStore.certificates = async () => [];
sessionLookups.academy = async () => new Date('2026-01-01T00:00:00Z');

const app = createApp();
const as = (academyId) => {
  const token = signToken({ sub: String(academyId), role: 'academy', academyId }, null);
  return (method, path, body) =>
    request(app)[method](`/api/academy${path}`).set('Authorization', `Bearer ${token}`).send(body);
};

const edited = {
  name: 'Anu Priya',
  fatherName: 'Kumar',
  motherName: 'Lata',
  parentPhone: '9876500000',
  whatsapp: '9876500000',
  email: 'anu.new@example.com',
  level: 7,
};

test('edit saves the details and keeps the level (a level change is its own action)', async () => {
  const res = await as(1)('put', '/students/1', edited);
  assert.equal(res.status, 200);
  assert.equal(res.body.student.name, 'Anu Priya');
  assert.equal(res.body.student.parentPhone, '9876500000');
  assert.equal(students.get(1).level, 3, 'level unchanged');
});

test('edit checks the fields', async () => {
  const res = await as(1)('put', '/students/1', { ...edited, email: 'not an email' });
  assert.equal(res.status, 400);
  assert.equal(res.body.error.field, 'email');
});

test('Send login again makes a new password, emails it and shows it once', async () => {
  const res = await as(1)('post', '/students/1/login');
  assert.equal(res.status, 200);
  const { password, sent } = res.body.login;
  assert.ok(await checkPassword(password, students.get(1).password_hash));
  assert.deepEqual(
    sent.map((s) => s.to),
    ['anu.parent@example.com'],
  );
  assert.match(mails[0].text, new RegExp(password));
  assert.ok(!JSON.stringify(messageLog).includes(password), 'never in the message log');
});

test('Send login goes by WhatsApp when nobody picks and email is not set up (D-93)', async () => {
  config.mailProvider = 'log';
  const whatsapp = memoryTransport();
  const undo = useTransports({ whatsapp });
  try {
    const page = await as(1)('get', '/students/1');
    assert.deepEqual(page.body.loginChannels, ['whatsapp']);
    const { sent } = (await as(1)('post', '/students/1/login')).body.login;
    assert.deepEqual(
      sent.map((s) => [s.channel, s.to, s.status]),
      [['whatsapp', '9876543210', 'sent']],
    );
    assert.equal(whatsapp.sent.length, 1);
    assert.equal(mails.length, 0);
  } finally {
    undo();
  }
});

test('Send login goes only where the academy ticked, and nowhere with nothing ticked', async () => {
  const whatsapp = memoryTransport();
  const undo = useTransports({ whatsapp });
  try {
    const channelsOf = async (sendBy) =>
      (await as(1)('post', '/students/1/login', { sendBy })).body.login.sent.map((s) => s.channel);
    assert.deepEqual(await channelsOf(['email']), ['email']);
    assert.deepEqual(await channelsOf(['whatsapp']), ['whatsapp']);
    assert.deepEqual(await channelsOf([]), []);
    assert.deepEqual([mails.length, whatsapp.sent.length], [1, 1]);
    assert.equal((await as(1)('post', '/students/1/login', { sendBy: ['in_app'] })).status, 400);
  } finally {
    undo();
  }
});

test('delete needs the name typed exactly', async () => {
  const wrong = await as(1)('delete', '/students/1', { confirmName: 'anu' });
  assert.equal(wrong.status, 400);
  assert.equal(wrong.body.error.code, 'NAME_MISMATCH');
  assert.ok(students.has(1));

  const right = await as(1)('delete', '/students/1', { confirmName: ' Anu ' });
  assert.equal(right.status, 204);
  assert.ok(!students.has(1));
});

test('the delete rule explains why it is blocked, and the page says so first', async () => {
  const page = await as(1)('get', '/students/2');
  assert.equal(page.body.canDelete.ok, false);
  assert.match(page.body.canDelete.reason, /taken tests/);

  const res = await as(1)('delete', '/students/2', { confirmName: 'Bala' });
  assert.equal(res.status, 409);
  assert.equal(res.body.error.code, 'STUDENT_HAS_HISTORY');
  assert.ok(students.has(2));
});

test("tenant isolation: academy 1 can't edit, re-send or delete academy 2's student", async () => {
  assert.equal((await as(1)('put', '/students/3', edited)).status, 404);
  assert.equal((await as(1)('post', '/students/3/login')).status, 404);
  assert.equal((await as(1)('delete', '/students/3', { confirmName: 'Arun' })).status, 404);
  assert.equal(students.get(3).name, 'Arun');
  assert.equal(mails.length, 0);
});
