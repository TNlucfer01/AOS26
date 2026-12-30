// AOS26: M04 academies tests (Add academy, Edit academy, first payment).
// Pretend tables in memory stand in for Postgres.

import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../app.js';
import { signToken } from '../middlewares/auth.js';
import { sessionLookups } from '../services/session.service.js';
import { academyStore } from '../models/academy.model.js';
import { packageStore } from '../models/package.model.js';
import { paymentStore } from '../models/payment.model.js';
import { mailer } from '../services/mail.service.js';
import { assessmentStore } from '../models/assessment.model.js';
import { notificationStore } from '../models/notification.model.js';

const OWNER = '66666666-6666-4666-8666-666666666666';
sessionLookups.owner = async (id) => (id === OWNER ? new Date('2026-01-01T00:00:00Z') : undefined);
const token = signToken({ sub: OWNER, role: 'owner' });
const asOwner = (req) => req.set('Authorization', `Bearer ${token}`);

let academies; // pretend table
let plansStarted; // what startFirstPlan was given
let mails;
let messageLog; // pretend notification_logs table

const PACKAGES = {
  1: { id: 1, name: 'Basic', price_per_month_paise: 99900, student_limit: 50, credits_per_month: 500 },
  2: { id: 2, name: 'Standard', price_per_month_paise: null, student_limit: null, credits_per_month: null },
};
packageStore.findPackage = async (id) => PACKAGES[id];

beforeEach(() => {
  academies = [];
  plansStarted = [];
  mails = [];
  messageLog = [];
});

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

function row(profile, id) {
  return {
    id,
    name: profile.name,
    owner_name: profile.ownerName,
    phone: profile.phone,
    whatsapp: profile.whatsapp,
    email: profile.email,
    address: profile.address,
    description: profile.description,
    status: 'pending_payment',
    student_limit: 0,
    credits_total: 0,
    credits_used: 0,
    students_used: 0,
  };
}

paymentStore.waitingFirst = async () => undefined;

function start(academy, plan, login) {
  const pkg = PACKAGES[plan.packageId];
  plansStarted.push({ plan, login });
  Object.assign(academy, {
    status: 'active',
    student_limit: pkg.student_limit,
    credits_total: pkg.credits_per_month * plan.months,
    login_username: login.username,
    package_id: plan.packageId,
    months: plan.months,
  });
}

Object.assign(academyStore, {
  async list() {
    return academies;
  },
  async findById(id) {
    const a = academies.find((x) => x.id === id);
    return a && { ...a };
  },
  async findTaken({ phone, email, exceptId }) {
    const others = academies.filter((a) => a.id !== exceptId);
    return { phone: others.some((a) => a.phone === phone), email: others.some((a) => a.email === email) };
  },
  async create(profile, plan, login) {
    const academy = row(profile, academies.length + 1);
    academies.push(academy);
    if (plan) start(academy, plan, login);
    return { ...academy };
  },
  async update(id, profile) {
    const a = academies.find((x) => x.id === id);
    if (!a) return undefined;
    Object.assign(a, row(profile, id), { status: a.status });
    return { ...a };
  },
  async recordFirstPayment(id, plan, login) {
    start(
      academies.find((x) => x.id === id),
      plan,
      login,
    );
    return this.findById(id);
  },
});

const app = createApp();

const sri = {
  name: 'Sri Abacus',
  ownerName: 'R. Kumar',
  phone: '+91 98765 43210',
  email: 'Office@SriAbacus.in',
};
const paid = {
  packageId: 1,
  months: 3,
  amountPaise: 299700,
  paidOn: '2026-12-10',
  paidBy: 'upi',
  reference: 'UPI 1234',
};

test('academies need an owner login', async () => {
  const res = await request(app).get('/api/owner/academies');
  assert.equal(res.status, 401);
});

test('Add academy without payment: it waits, with no login', async () => {
  const res = await asOwner(request(app).post('/api/owner/academies').send(sri));
  assert.equal(res.status, 201);
  assert.equal(res.body.academy.status, 'pending_payment');
  assert.equal(res.body.academy.phone, '9876543210'); // stored as 10 digits
  assert.equal(res.body.academy.email, 'office@sriabacus.in'); // stored in lower case
  assert.equal(res.body.login, null);
  assert.equal(mails.length, 0);
});

test('Add academy marked as paid: plan, credits and login start', async () => {
  const res = await asOwner(
    request(app)
      .post('/api/owner/academies')
      .send({ ...sri, plan: paid }),
  );
  assert.equal(res.status, 201);
  assert.equal(res.body.academy.status, 'active');
  assert.equal(res.body.academy.studentLimit, 50);
  assert.equal(res.body.academy.creditsTotal, 1500); // 500 a month x 3 months

  const { plan, login } = plansStarted[0];
  assert.equal(plan.ownerId, OWNER); // who marked it paid
  assert.equal(plan.packageId, 1);
  assert.equal(login.username, 'office@sriabacus.in');
  assert.match(login.passwordHash, /^\$2[ab]\$12\$/); // only the hash is stored

  // The owner sees the password once, and the email hides it from the log.
  assert.equal(res.body.login.password.length, 12);
  assert.equal(res.body.login.emailed, false); // MAIL_PROVIDER=log: not really sent
  assert.equal(mails[0].to, 'office@sriabacus.in');
  assert.deepEqual(mails[0].secrets, [res.body.login.password]);

  // The message log keeps who it went to and the subject (migration 006),
  // and says plainly that it wasn't really sent.
  assert.equal(messageLog.length, 1);
  assert.equal(messageLog[0].trigger, 'login_details');
  assert.equal(messageLog[0].channel, 'email');
  assert.equal(messageLog[0].recipient, 'office@sriabacus.in');
  assert.equal(messageLog[0].subject, 'Your Abacus Online login');
  assert.equal(messageLog[0].status, 'failed');
  assert.equal(JSON.stringify(messageLog).includes(res.body.login.password), false);
});

test('a failing message log never stops the academy being added', async () => {
  const realStart = notificationStore.start;
  notificationStore.start = async () => {
    throw new Error('log table missing');
  };
  try {
    const res = await asOwner(
      request(app)
        .post('/api/owner/academies')
        .send({ ...sri, plan: paid }),
    );
    assert.equal(res.status, 201);
    assert.equal(mails.length, 1);
  } finally {
    notificationStore.start = realStart;
  }
});

test('a duplicate phone or email is refused (D-33)', async () => {
  await asOwner(request(app).post('/api/owner/academies').send(sri));
  const samePhone = await asOwner(
    request(app)
      .post('/api/owner/academies')
      .send({ ...sri, email: 'other@example.com', phone: '09876543210' }),
  );
  assert.equal(samePhone.status, 409);
  assert.equal(samePhone.body.error.field, 'phone');

  const sameEmail = await asOwner(
    request(app)
      .post('/api/owner/academies')
      .send({ ...sri, phone: '9123456789', email: 'OFFICE@sriabacus.in' }),
  );
  assert.equal(sameEmail.status, 409);
  assert.equal(sameEmail.body.error.field, 'email');
});

test('profile checks name the wrong field', async () => {
  const cases = [
    [{ ...sri, name: '' }, 'name'],
    [{ ...sri, ownerName: ' ' }, 'ownerName'],
    [{ ...sri, phone: '12345' }, 'phone'],
    [{ ...sri, phone: '123456789' }, 'phone'],
    [{ ...sri, phone: '12345678901' }, 'phone'],
    [{ ...sri, whatsapp: '555' }, 'whatsapp'],
    [{ ...sri, whatsapp: '123456789' }, 'whatsapp'],
    [{ ...sri, whatsapp: '12345678901' }, 'whatsapp'],
    [{ ...sri, email: 'not-an-email' }, 'email'],
  ];
  for (const [body, field] of cases) {
    const res = await asOwner(request(app).post('/api/owner/academies').send(body));
    assert.equal(res.status, 400, field);
    assert.equal(res.body.error.field, field);
  }
});

test('academy phone and whatsapp accept any 10-digit number regardless of starting digit', async () => {
  const res = await asOwner(
    request(app)
      .post('/api/owner/academies')
      .send({ ...sri, phone: '0123456789', whatsapp: '4567890123' }),
  );
  assert.equal(res.status, 201);
  assert.equal(res.body.academy.phone, '0123456789');
  assert.equal(res.body.academy.whatsapp, '4567890123');
});

test('payment checks: package set, plan length, date not in the future', async () => {
  const cases = [
    [{ ...paid, packageId: 2 }, 'packageId', 'PACKAGE_NOT_SET'],
    [{ ...paid, packageId: 9 }, 'packageId', 'REQUIRED'],
    [{ ...paid, months: 2 }, 'months', 'INVALID'],
    [{ ...paid, paidOn: '2999-01-01' }, 'paidOn', 'INVALID_DATE'],
    [{ ...paid, paidOn: '2026-02-30' }, 'paidOn', 'INVALID_DATE'],
    [{ ...paid, amountPaise: -5 }, 'amountPaise', 'INVALID_NUMBER'],
  ];
  for (const [plan, field, code] of cases) {
    const res = await asOwner(
      request(app)
        .post('/api/owner/academies')
        .send({ ...sri, plan }),
    );
    assert.equal(res.status, 400, field);
    assert.equal(res.body.error.field, field);
    assert.equal(res.body.error.code, code);
  }
  assert.equal(academies.length, 0); // nothing half-saved
});

test('Edit academy changes the details and keeps its own phone', async () => {
  await asOwner(request(app).post('/api/owner/academies').send(sri));
  const res = await asOwner(
    request(app)
      .put('/api/owner/academies/1')
      .send({ ...sri, name: 'Sri Abacus Academy', address: '12 MG Road' }),
  );
  assert.equal(res.status, 200);
  assert.equal(res.body.academy.name, 'Sri Abacus Academy');
  assert.equal(res.body.academy.address, '12 MG Road');
});

test('Mark first payment as paid, once', async () => {
  await asOwner(request(app).post('/api/owner/academies').send(sri));
  const first = await asOwner(request(app).post('/api/owner/academies/1/first-payment').send(paid));
  assert.equal(first.status, 200);
  assert.equal(first.body.academy.status, 'active');
  assert.ok(first.body.login.password);

  const again = await asOwner(request(app).post('/api/owner/academies/1/first-payment').send(paid));
  assert.equal(again.status, 409);
  assert.equal(again.body.error.code, 'ALREADY_PAID');
});

test('an unknown academy is 404', async () => {
  const res = await asOwner(request(app).put('/api/owner/academies/42').send(sri));
  assert.equal(res.status, 404);
});

// ---- Assessments tab ------------------------------------------------------

// Academy 1 ran one assessment; academy 2's assessment must stay out of reach.
const TESTS = [
  {
    academy: 1,
    row: {
      id: 10,
      public_code: 'A-0010',
      name: 'Weekly test 1',
      status: 'closed',
      sent_at: '2026-12-01T04:30:00Z',
      closed_at: '2026-12-02T04:30:00Z',
      levels: [1, 2],
      time_limit_minutes: 10,
      ends_at: '2026-12-02T04:30:00Z',
      out_of: '20',
      students_took: '2',
      students_assigned: '3',
      average_score: '16.5',
      created_by: 'office@sriabacus.in',
    },
  },
  { academy: 2, row: { id: 20, name: 'Other academy test' } },
];
Object.assign(assessmentStore, {
  async listForAcademy(academyId) {
    return TESTS.filter((t) => t.academy === academyId).map((t) => t.row);
  },
  async find(academyId, id) {
    return TESTS.find((t) => t.academy === academyId && t.row.id === id)?.row;
  },
  async attempts() {
    return [
      {
        id: 51,
        student_id: 5,
        name: 'Anu',
        roll_no: 'R5',
        level: 2,
        status: 'submitted',
        score: 18,
        out_of: 20,
        accuracy_percent: '90.00',
        time_taken_seconds: 540,
      },
      {
        id: 61,
        student_id: 6,
        name: 'Bala',
        roll_no: 'R6',
        level: 1,
        status: 'auto_submitted',
        score: 15,
        out_of: 30,
        accuracy_percent: '50.00',
        time_taken_seconds: 600,
      },
      { id: 71, student_id: 7, name: 'Chitra', roll_no: 'R7', level: 2, status: 'assigned', out_of: 20 },
    ];
  },
});

test('Assessments tab lists what the academy ran, without who made it', async () => {
  await asOwner(request(app).post('/api/owner/academies').send(sri));
  const res = await asOwner(request(app).get('/api/owner/academies/1/assessments'));
  assert.equal(res.status, 200);
  assert.equal(res.body.assessments.length, 1);
  const [a] = res.body.assessments;
  assert.equal(a.name, 'Weekly test 1');
  assert.equal(a.studentsTook, 2);
  assert.equal(a.averageScore, 16.5);
  assert.equal(a.outOf, 20);
  assert.equal('createdBy' in a || 'created_by' in a, false); // stored, not shown
});

test("one assessment shows its results: who took it, each level, and who hasn't", async () => {
  await asOwner(request(app).post('/api/owner/academies').send(sri));
  const res = await asOwner(request(app).get('/api/owner/academies/1/assessments/10'));
  assert.equal(res.status, 200);
  assert.deepEqual(
    res.body.students.map((s) => [
      s.name,
      s.level,
      s.rank,
      s.score,
      s.outOf,
      s.accuracyPercent,
      s.timeTakenSeconds,
      s.autoSubmitted,
    ]),
    [
      ['Bala', 1, 1, 15, 30, 50, 600, true],
      ['Anu', 2, 1, 18, 20, 90, 540, false],
    ],
  );
  assert.equal(res.body.assessment.timeLimitMinutes, 10);
  assert.deepEqual([res.body.summary.took, res.body.summary.assigned], [2, 3]);
  assert.equal(res.body.summary.averageTimeSeconds, 570);
  assert.deepEqual(
    res.body.levels.map((l) => [l.level, l.took, l.assigned]),
    [
      [1, 1, 1],
      [2, 1, 2],
    ],
  );
  assert.deepEqual(res.body.notTaken, [
    { id: 7, name: 'Chitra', rollNo: 'R7', levelName: 'Level 2', stateWords: 'Missed' },
  ]);
});

test("another academy's assessment is not found", async () => {
  await asOwner(request(app).post('/api/owner/academies').send(sri));
  const res = await asOwner(request(app).get('/api/owner/academies/1/assessments/20'));
  assert.equal(res.status, 404);
});
