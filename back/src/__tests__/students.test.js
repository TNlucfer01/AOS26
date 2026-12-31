// AOS26: M07 students tests (Waiting approval on create, Approve credentials email & dialog).
// Pretend tables in memory stand in for Postgres.

import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../app.js';
import { signToken } from '../middlewares/auth.js';
import { sessionLookups } from '../services/session.service.js';
import { studentStore } from '../models/student.model.js';
import { notificationStore } from '../models/notification.model.js';
import { mailer } from '../services/mail.service.js';
import { config } from '../config/env.js';
import { studentPassword } from '../services/login.service.js';
import { AppError } from '../utils/httpError.js';

const OWNER = '66666666-6666-4666-8666-666666666666';
sessionLookups.owner = async (id) => (id === OWNER ? new Date('2026-01-01T00:00:00Z') : undefined);
const token = signToken({ sub: OWNER, role: 'owner' });
const asOwner = (req) => req.set('Authorization', `Bearer ${token}`);

const realMailProvider = config.mailProvider;
const realMailerSend = mailer.send;

let students;
let mails;
let messageLog;
let setLoginCalls;

beforeEach(() => {
  students = [];
  mails = [];
  messageLog = [];
  setLoginCalls = [];
  config.mailProvider = 'resend';
  Object.assign(config.mail, { resendApiKey: 'test-key', from: 'login@example.com' });
  mailer.send = async (message) => {
    mails.push(message);
  };
  Object.assign(notificationStore, {
    async start(entry) {
      messageLog.push({ ...entry, status: 'sending' });
      return messageLog.length;
    },
    async finish(id, result) {
      Object.assign(messageLog[id - 1], result);
    },
  });
  Object.assign(studentStore, {
    async findById(id) {
      const s = students.find((x) => x.id === Number(id));
      return s && { ...s };
    },
    async create(input) {
      const id = students.length + 1;
      const rollNo = `AB${10000 + id}`;
      const row = {
        id,
        academy_id: input.academyId,
        academy_name: 'Sunrise Academy',
        name: input.name,
        father_name: input.fatherName,
        mother_name: input.motherName,
        parent_phone: input.parentPhone,
        whatsapp: input.whatsapp,
        email: input.email,
        level: input.level,
        roll_no: rollNo,
        login_username: rollNo,
        has_login: false,
        status: 'waiting_approval',
        created_at: '2026-12-13T00:00:00.000Z',
      };
      students.push(row);
      return { ...row };
    },
    async setLogin(id, login) {
      setLoginCalls.push({ id, login });
      const s = students.find((x) => x.id === Number(id));
      if (s) {
        s.login_username = login.username;
        s.has_login = true;
      }
    },
    async approve(id, login) {
      const s = students.find((x) => x.id === Number(id));
      if (!s) throw new AppError(404, 'NOT_FOUND', 'No such student.');
      if (s.status !== 'waiting_approval') {
        throw new AppError(409, 'INVALID_STATUS', `Cannot change student from ${s.status} to active.`);
      }
      s.status = 'active';
      setLoginCalls.push({ id: Number(id), login });
      s.login_username = login.username;
      s.has_login = true;
      return { ...s };
    },
  });
});

afterEach(() => {
  config.mailProvider = realMailProvider;
  mailer.send = realMailerSend;
});

const app = createApp();

const validStudent = {
  academyId: 1,
  name: 'Asha',
  fatherName: 'Kumar',
  motherName: 'Lata',
  parentPhone: '9876543210',
  whatsapp: '9876543210',
  email: 'asha@example.com',
  level: 1,
};

test('creating a student sets waiting_approval and does not generate or return a password', async () => {
  const res = await asOwner(request(app).post('/api/owner/students').send(validStudent));
  assert.equal(res.status, 201);
  assert.equal(res.body.student.status, 'waiting_approval');
  assert.equal(res.body.student.hasLogin, false);
  assert.equal(res.body.login, undefined);
  assert.equal(setLoginCalls.length, 0);
  assert.equal(mails.length, 0);
});

test('approving a waiting_approval student activates them, generates and emails login, and returns { username, password }', async () => {
  const created = await asOwner(request(app).post('/api/owner/students').send(validStudent));
  const id = created.body.student.id;

  const approved = await asOwner(request(app).post(`/api/owner/students/${id}/approve`));
  assert.equal(approved.status, 200);
  assert.equal(approved.body.student.status, 'active');
  assert.equal(approved.body.student.hasLogin, true);
  assert.equal(approved.body.login.username, created.body.student.rollNo);
  assert.equal(typeof approved.body.login.password, 'string');
  assert.equal(approved.body.login.password, 'asha3210'); // name + parent's phone (D-89)
  assert.deepEqual(approved.body.login.sent, [
    {
      channel: 'email',
      to: 'asha@example.com',
      status: 'sent',
      error: null,
      words: 'Email sent to asha@example.com.',
    },
  ]);

  assert.equal(setLoginCalls.length, 1);
  assert.equal(mails.length, 1);
  assert.equal(mails[0].to, 'asha@example.com');
  assert.match(mails[0].text, new RegExp(`Username: ${approved.body.login.username}`));
  assert.match(mails[0].text, new RegExp(`Password: ${approved.body.login.password}`));

  // Approving an already-active student is refused with 409.
  const again = await asOwner(request(app).post(`/api/owner/students/${id}/approve`));
  assert.equal(again.status, 409);
});

test('a student password is 4 letters of the name and the last 4 digits of the phone (D-89)', () => {
  const password = (name, phone = '9876543210') => studentPassword({ name, parent_phone: phone });
  assert.equal(password('Priya'), 'priy3210');
  assert.equal(password('Anu'), 'anu3210');
  assert.equal(password('S. Anu'), 'sanu3210');
  for (const [name, phone] of [
    ['Priya', null],
    ['அனு', '9876543210'],
  ]) {
    assert.throws(() => password(name, phone), { code: 'STUDENT_DETAILS_MISSING' });
  }
});

test('names are saved in English letters only', async () => {
  for (const field of ['name', 'fatherName', 'motherName']) {
    const res = await asOwner(
      request(app)
        .post('/api/owner/students')
        .send({ ...validStudent, [field]: 'அனு' }),
    );
    assert.equal(res.status, 400);
    assert.equal(res.body.error.code, 'INVALID_NAME');
    assert.equal(res.body.error.field, field);
  }
});
