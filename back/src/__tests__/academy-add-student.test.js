// AOS26: Academy app Add and approve a student (app ticket #9). Pretend
// stores stand in for Postgres; the routes are called the way the app does
// (seam 1). The real approve rules (services/student.lifecycle.js) and the
// real login message (services/login.service.js) run.

import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../app.js';
import { config } from '../config/env.js';
import { signToken } from '../middlewares/auth.js';
import { studentStore } from '../models/student.model.js';
import { notificationStore } from '../models/notification.model.js';
import { mailer } from '../services/mail.service.js';
import { sessionLookups } from '../services/session.service.js';
import { checkPassword } from '../services/password.service.js';
import { AppError } from '../utils/httpError.js';

const realMailProvider = config.mailProvider;
const realMailerSend = mailer.send;

let students;
let mails;
let messageLog;
let limits; // academyId -> { limit, expired }

beforeEach(() => {
  students = [
    {
      id: 50,
      academy_id: 2,
      academy_name: 'Academy 2',
      name: 'Arun',
      level: 1,
      status: 'waiting_approval',
      roll_no: 'AB10050',
    },
  ];
  mails = [];
  messageLog = [];
  limits = { 1: { limit: 2, expired: false }, 2: { limit: 10, expired: false } };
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
  Object.assign(studentStore, {
    async findById(id) {
      const s = students.find((x) => x.id === Number(id));
      return s && { ...s };
    },
    async create(input) {
      const rule = limits[input.academyId];
      if (rule.expired) {
        throw new AppError(
          409,
          'NOT_ACTIVE',
          "Academy can't add students: its plan ended. Renew the plan first.",
        );
      }
      if (students.filter((s) => s.academy_id === input.academyId).length >= rule.limit) {
        throw new AppError(
          409,
          'STUDENT_LIMIT',
          'This academy has used all its student places. Raise the limit.',
        );
      }
      const id = students.length + 100;
      const row = {
        id,
        academy_id: input.academyId,
        academy_name: `Academy ${input.academyId}`,
        name: input.name,
        father_name: input.fatherName,
        mother_name: input.motherName,
        parent_phone: input.parentPhone,
        whatsapp: input.whatsapp,
        email: input.email,
        level: input.level,
        roll_no: `AB${10000 + id}`,
        status: 'waiting_approval',
      };
      students.push(row);
      return { ...row };
    },
    async approve(id, login) {
      const s = students.find((x) => x.id === Number(id));
      if (s.status !== 'waiting_approval') {
        throw new AppError(409, 'INVALID_STATUS', `Cannot change student from ${s.status} to active.`);
      }
      if (limits[s.academy_id].expired) {
        throw new AppError(409, 'NOT_ACTIVE', "Academy can't approve students. Renew the plan first.");
      }
      Object.assign(s, {
        status: 'active',
        login_username: login.username,
        password_hash: login.passwordHash,
      });
      return { ...s };
    },
  });
});

afterEach(() => {
  config.mailProvider = realMailProvider;
  mailer.send = realMailerSend;
});

sessionLookups.academy = async () => new Date('2026-01-01T00:00:00Z');
const app = createApp();
const as = (id) => {
  const token = signToken({ sub: String(id), role: 'academy', academyId: id }, null);
  return (method, path, body) =>
    request(app)[method](`/api/academy${path}`).set('Authorization', `Bearer ${token}`).send(body);
};

const asha = {
  name: 'Asha',
  fatherName: 'Kumar',
  motherName: 'Lata',
  parentPhone: '9876543210',
  whatsapp: '9876543210',
  email: 'asha.parent@example.com',
  level: 1,
};

test('Save for later: the student waits for approval and no login is made', async () => {
  const res = await as(1)('post', '/students', asha);
  assert.equal(res.status, 201);
  assert.equal(res.body.student.status, 'waiting_approval');
  assert.equal(res.body.student.statusWords, 'Waiting approval');
  assert.equal(res.body.login, undefined);
  assert.equal(mails.length, 0);
  assert.equal(students.at(-1).academy_id, 1);
});

test('Add and send login: approved at once, the password shown once and emailed to the parent', async () => {
  const res = await as(1)('post', '/students', { ...asha, approve: true });
  assert.equal(res.status, 201);
  assert.equal(res.body.student.status, 'active');
  const { username, password, sent } = res.body.login;
  assert.equal(username, res.body.student.rollNo);
  assert.equal(typeof password, 'string');
  assert.deepEqual(
    sent.map((s) => [s.channel, s.to]),
    [['email', 'asha.parent@example.com']],
  );
  assert.equal(mails.length, 1);
  assert.match(mails[0].text, new RegExp(password));

  const saved = students.at(-1);
  assert.notEqual(saved.password_hash, password, 'stored only as a hash');
  assert.ok(await checkPassword(password, saved.password_hash));
  assert.ok(!JSON.stringify(messageLog).includes(password), 'never in the message log');
});

test('approve later from the student row works the same', async () => {
  const added = await as(1)('post', '/students', asha);
  const res = await as(1)('post', `/students/${added.body.student.id}/approve`);
  assert.equal(res.status, 200);
  assert.equal(res.body.student.status, 'active');
  assert.equal(typeof res.body.login.password, 'string');

  const again = await as(1)('post', `/students/${added.body.student.id}/approve`);
  assert.equal(again.status, 409);
  assert.equal(again.body.error.code, 'INVALID_STATUS');
});

test('at the student limit: refused with a reason, offering Buy add-on and Change package', async () => {
  await as(1)('post', '/students', asha);
  await as(1)('post', '/students', { ...asha, name: 'Bala' });
  const res = await as(1)('post', '/students', { ...asha, name: 'Chitra' });
  assert.equal(res.status, 409);
  assert.equal(res.body.error.code, 'STUDENT_LIMIT');
  assert.match(res.body.error.message, /^You have used all your student places/);
  assert.deepEqual(res.body.error.offers, ['buy_addon', 'change_package']);
});

test("an ended plan: the server's reason, offering Renew", async () => {
  limits[1].expired = true;
  const res = await as(1)('post', '/students', asha);
  assert.equal(res.status, 409);
  assert.equal(res.body.error.code, 'NOT_ACTIVE');
  assert.match(res.body.error.message, /Renew/);
  assert.deepEqual(res.body.error.offers, ['renew']);
});

test('a missing field is a clear field error', async () => {
  const res = await as(1)('post', '/students', { ...asha, fatherName: '' });
  assert.equal(res.status, 400);
  assert.equal(res.body.error.field, 'fatherName');
});

test("tenant isolation: academy 1 can't approve academy 2's student, and adds only to itself", async () => {
  const res = await as(1)('post', '/students/50/approve');
  assert.equal(res.status, 404);
  assert.equal(students[0].status, 'waiting_approval');

  const added = await as(1)('post', '/students', { ...asha, academyId: 2 });
  assert.equal(
    students.find((s) => s.id === added.body.student.id).academy_id,
    1,
    'academyId in the body is ignored',
  );
});
