// AOS26: the link in a Student login message that logs in with one press (D-106): who
// its key is for, and when it stops working. Pure: no database needed.

import { test, mock } from 'node:test';
import assert from 'node:assert/strict';

import { config } from '../config/env.js';
import { signToken } from '../middlewares/auth.js';
import { studentLoginLink, studentOfLoginKey } from '../services/login.link.js';
import { sendLogin } from '../services/login.service.js';
import { notificationStore } from '../models/notification.model.js';
import { memoryTransport, useTransports } from '../services/transport.js';

const ANU = { id: 42, password_hash: 'hash-1' };
const find = (student) => async (id) => (Number(id) === student.id ? student : undefined);

test('the key finds its student, and the address never sends it to a server', async () => {
  const { url, key } = studentLoginLink(42, 'hash-1');
  assert.equal(url, `${config.appUrl}/student-app#login=${key}`);
  assert.equal(await studentOfLoginKey(key, find(ANU)), ANU);
});

test('a newer login, a week, or any other token: no login', async () => {
  const { key } = studentLoginLink(42, 'hash-1');
  assert.equal(await studentOfLoginKey(key, find({ ...ANU, password_hash: 'hash-2' })), null);
  assert.equal(await studentOfLoginKey(key, async () => undefined), null, 'deleted');
  const other = studentLoginLink(43, 'hash-1').key;
  assert.equal(await studentOfLoginKey(other, async () => ({ ...ANU, password_hash: 'hash-9' })), null);
  for (const wrong of [undefined, '', 'abc', 42, signToken({ sub: '42', role: 'student' })]) {
    assert.equal(await studentOfLoginKey(wrong, find(ANU)), null);
  }
  mock.timers.enable({ apis: ['Date'], now: Date.now() + 8 * 864e5 });
  try {
    assert.equal(await studentOfLoginKey(key, find(ANU)), null, 'after a week');
  } finally {
    mock.timers.reset();
  }
});

test('the login message carries it, and the message log never does', async (t) => {
  const email = memoryTransport();
  const whatsapp = memoryTransport();
  const undo = useTransports({ email, whatsapp });
  const before = { url: config.studentApp.downloadUrl, ...config.whatsapp };
  const logged = [];
  t.mock.method(notificationStore, 'start', async (entry) => logged.push(entry));
  t.mock.method(notificationStore, 'finish', async () => {});
  t.after(() => {
    undo();
    config.studentApp.downloadUrl = before.url;
    Object.assign(config.whatsapp, before);
  });
  Object.assign(config.whatsapp, { loginTemplate: 'login', studentLoginTemplate: 'student_login' });
  const who = {
    greeting: 'Ravi',
    label: 'Anu',
    email: 'a@test.local',
    whatsapp: '9876543210',
    studentId: 42,
  };
  const login = { username: 'AB10042', password: 'anuk3210', passwordHash: 'hash-1' };

  config.studentApp.downloadUrl = 'https://example.com/student-app';
  await sendLogin(who, login, ['email', 'whatsapp']);
  const link = /(\S+\/student-app#login=(\S+))/.exec(email.sent[0].text);
  assert.equal(await studentOfLoginKey(link[2], find(ANU)), ANU);
  assert.match(whatsapp.sent[0].whatsappTemplate.params[3], /\/student-app#login=/);
  assert.doesNotMatch(JSON.stringify(logged), /#login=|anuk3210/);

  config.studentApp.downloadUrl = '';
  await sendLogin(who, login, ['email']);
  assert.doesNotMatch(email.sent[1].text, /#login=/, 'not before the app can be downloaded');
});
