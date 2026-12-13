// AOS26: release 1 rules that need no database: question answers, the
// price of changing package, CSV safety, the Razorpay signature, and the
// checks that run before any database call.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import request from 'supertest';
import { createApp } from '../app.js';
import { signToken } from '../middlewares/auth.js';
import { sessionLookups } from '../services/session.service.js';
import { computeAnswer } from '../services/question.rules.js';
import { changeQuote } from '../models/plan.model.js';
import { gstFromBase, splitGstFromTotal, withGst } from '../utils/gst.js';
import { toCsv } from '../utils/csv.js';
import { config } from '../config/env.js';
import { webhookSignatureValid } from '../services/razorpay.service.js';
import { questionStore } from '../models/question.model.js';
import { studentStore } from '../models/student.model.js';

const OWNER = '77777777-7777-4777-8777-777777777777';
sessionLookups.owner = async (id) => (id === OWNER ? new Date('2026-01-01T00:00:00Z') : undefined);
const token = signToken({ sub: OWNER, role: 'owner' });
const asOwner = (req) => req.set('Authorization', `Bearer ${token}`);
const app = createApp();

test('answers are worked out for each question type', () => {
  assert.equal(computeAnswer('add_sub', [12, -5, 30]), 37);
  assert.equal(computeAnswer('multiply', [12, 12]), 144);
  assert.equal(computeAnswer('divide', [10, 4]), 2.5);
  assert.equal(computeAnswer('divide', [10, 3]), 3.3333);
});

test('18% GST helpers round cleanly and split totals without losing a paisa', () => {
  assert.equal(gstFromBase(100000), 18000);
  assert.equal(withGst(100000), 118000);
  assert.deepEqual(splitGstFromTotal(118000), { baseAmountPaise: 100000, gstPaise: 18000 });
  const odd = splitGstFromTotal(199900);
  assert.equal(odd.baseAmountPaise + odd.gstPaise, 199900);
});

test('changing package: pay the difference + 18% GST for the days left, never below zero', () => {
  const basic = { price_per_month_paise: 100000, credits_per_month: 500 };
  const pro = { price_per_month_paise: 300000, credits_per_month: 2000 };
  assert.deepEqual(changeQuote({ fromPackage: basic, toPackage: pro, days: 15 }), {
    baseAmountPaise: 100000,
    gstPaise: 18000,
    amountPaise: 118000,
    credits: 750,
    days: 15,
  });
  assert.equal(changeQuote({ fromPackage: pro, toPackage: basic, days: 15 }).amountPaise, 0);
});

test('CSV cells are quoted and formulas are made harmless', () => {
  const csv = toCsv([['Name', (r) => r.name]], [{ name: 'Sri, Abacus' }, { name: '=HYPERLINK("x")' }]);
  assert.equal(csv.split('\n')[1].trim(), '"Sri, Abacus"');
  assert.ok(csv.includes(`"'=HYPERLINK(""x"")"`));
});

test('the Razorpay webhook needs a valid signature', async () => {
  config.razorpay.webhookSecret = 'test-secret';
  const body = JSON.stringify({ event: 'payment_link.paid' });
  const good = createHmac('sha256', 'test-secret').update(body).digest('hex');
  assert.equal(webhookSignatureValid(Buffer.from(body), good), true);
  assert.equal(webhookSignatureValid(Buffer.from(body), 'nope'), false);
  const res = await request(app)
    .post('/api/public/razorpay/webhook')
    .set('Content-Type', 'application/json')
    .set('X-Razorpay-Signature', 'nope')
    .send(body);
  assert.equal(res.status, 400);
  // An event we don't act on is still answered 200, so Razorpay stops retrying.
  const other = JSON.stringify({ event: 'payment.captured' });
  const ok = await request(app)
    .post('/api/public/razorpay/webhook')
    .set('Content-Type', 'application/json')
    .set('X-Razorpay-Signature', createHmac('sha256', 'test-secret').update(other).digest('hex'))
    .send(other);
  assert.equal(ok.status, 200);
  assert.equal(ok.body.ignored, 'payment.captured');
});

test('a question with a wrong answer or too many numbers is refused', async () => {
  let saved = 0;
  questionStore.create = async () => {
    saved += 1;
  };
  const wrong = await asOwner(
    request(app)
      .post('/api/owner/questions')
      .send({ level: 1, type: 'multiply', numbers: [3, 4], answer: 13 }),
  );
  assert.equal(wrong.status, 400);
  assert.equal(wrong.body.error.field, 'answer');
  const three = await asOwner(
    request(app)
      .post('/api/owner/questions')
      .send({ level: 1, type: 'divide', numbers: [9, 3, 1], answer: 3 }),
  );
  assert.equal(three.body.error.field, 'numbers');
  const byZero = await asOwner(
    request(app)
      .post('/api/owner/questions')
      .send({ level: 1, type: 'divide', numbers: [9, 0], answer: 0 }),
  );
  assert.equal(byZero.status, 400);
  const badLevel = await asOwner(
    request(app)
      .post('/api/owner/questions')
      .send({ level: 9, type: 'add_sub', numbers: [1, 2], answer: 3 }),
  );
  assert.equal(badLevel.body.error.field, 'level');
  assert.equal(saved, 0);
});

test('every student field is required, names are letters only, phones are 10 digits', async () => {
  let created = 0;
  studentStore.create = async () => {
    created += 1;
  };
  const full = {
    academyId: 1,
    name: 'Asha',
    fatherName: 'Ravi',
    motherName: 'Meena',
    parentPhone: '9876543210',
    whatsapp: '9876543210',
    email: 'asha@example.com',
    level: 2,
  };
  const post = (body) => asOwner(request(app).post('/api/owner/students').send(body));

  for (const field of ['fatherName', 'motherName', 'parentPhone', 'whatsapp', 'email']) {
    const res = await post({ ...full, [field]: '' });
    assert.equal(res.status, 400, field);
    assert.equal(res.body.error.field, field);
  }
  assert.equal((await post({ ...full, name: 'Asha123' })).body.error.field, 'name');
  assert.equal((await post({ ...full, parentPhone: '123456789' })).body.error.field, 'parentPhone');
  assert.equal((await post({ ...full, parentPhone: '98765432101' })).body.error.field, 'parentPhone');
  assert.equal((await post({ ...full, whatsapp: '123456789' })).body.error.field, 'whatsapp');
  assert.equal((await post({ ...full, whatsapp: '12345678901' })).body.error.field, 'whatsapp');
  const { academyId, ...noAcademy } = full;
  assert.equal(academyId, 1);
  assert.equal((await post(noAcademy)).body.error.field, 'academyId');
  assert.equal(created, 0);

  // Any 10-digit number starting 0-9 passes request validation (reaches studentStore.create).
  let savedStudent;
  studentStore.create = async (fields) => {
    created += 1;
    savedStudent = {
      id: 1,
      academy_id: fields.academyId,
      academy_name: 'Test Academy',
      roll_no: 'AOS-0001',
      name: fields.name,
      father_name: fields.fatherName,
      mother_name: fields.motherName,
      parent_phone: fields.parentPhone,
      whatsapp: fields.whatsapp,
      email: fields.email,
      level: fields.level,
      status: 'active',
      created_at: new Date(),
    };
    return savedStudent;
  };
  studentStore.setLogin = async () => {};
  studentStore.findById = async () => savedStudent;
  const ok = await post({ ...full, parentPhone: '0123456789', whatsapp: '2345678901' });
  assert.equal(ok.status, 201);
  assert.equal(ok.body.student.parentPhone, '0123456789');
  assert.equal(ok.body.student.whatsapp, '2345678901');
  assert.equal(created, 1);
});

test('payments and students pages need the owner login', async () => {
  for (const path of [
    '/api/owner/payments',
    '/api/owner/students',
    '/api/owner/questions/levels',
    '/api/owner/dashboard',
  ]) {
    assert.equal((await request(app).get(path)).status, 401, path);
  }
});
