// AOS26: Academy app "Download receipt" (D-91). Pretend store rows stand in for
// Postgres; the real rows are read in db-academy-app-examples.test.js.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { createApp } from '../app.js';
import { config } from '../config/env.js';
import { signToken } from '../middlewares/auth.js';
import { paymentStore } from '../models/payment.model.js';
import { planStore } from '../models/plan.model.js';
import { receiptContent } from '../services/receipt.pdf.js';
import { sessionLookups } from '../services/session.service.js';

const paid = {
  id: 42,
  academy_id: 1,
  purpose: 'renew',
  package_name: 'Standard',
  status: 'paid',
  method: 'razorpay',
  razorpay_payment_id: 'pay_test42',
  reference: null,
  amount_paise: 118000,
  base_amount_paise: 100000,
  gst_paise: 18000,
  paid_at: new Date('2026-12-01T05:00:00Z'),
  academy_name: 'ஸ்ரீ Abacus Academy', // a Tamil name must not stop the PDF
  academy_owner_name: 'Ravi',
  academy_phone: '9876543210',
  academy_email: 'sri@abacus.test',
  academy_address: '1 Main Road\nMadurai',
};
const plan = {
  package_name: 'Standard',
  starts_at: new Date('2026-12-01T05:00:00Z'),
  ends_at: new Date('2027-01-01T05:00:00Z'),
};
const payments = [
  paid,
  { ...paid, id: 43, status: 'pending', paid_at: null },
  { ...paid, id: 44, status: 'failed', paid_at: null },
  { ...paid, id: 45, academy_id: 2 },
];
paymentStore.findForAcademy = async (id, academyId) =>
  payments.find((p) => p.id === id && p.academy_id === academyId);
planStore.findPaymentDetail = async (id) => {
  const payment = payments.find((p) => p.id === id);
  return payment && { payment, plan, creditsAdded: 0 };
};
sessionLookups.academy = async () => new Date('2026-01-01T00:00:00Z');

const app = createApp();
const login = signToken({ sub: '1', role: 'academy', academyId: 1 }, null);
const receiptOf = (id, token = login) =>
  request(app).get(`/api/academy/payments/${id}/receipt`).set('Authorization', `Bearer ${token}`);
const download = (pass) => request(app).get('/api/public/receipts/MT-R-000042.pdf').query({ pass });
const passOf = (path) => new URL(path, 'http://localhost').searchParams.get('pass');

test('a paid payment gives an address, and a browser with no login downloads the PDF there', async () => {
  const res = await receiptOf(42);
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.receiptNo, 'MT-R-000042');
  assert.match(res.body.path, /^\/api\/public\/receipts\/MT-R-000042\.pdf\?pass=/);

  const file = await request(app).get(res.body.path).responseType('blob');
  assert.equal(file.status, 200);
  assert.equal(file.headers['content-type'], 'application/pdf');
  assert.equal(file.headers['content-disposition'], 'attachment; filename="MT-R-000042.pdf"');
  assert.equal(file.headers['cache-control'], 'no-store');
  assert.equal(file.body.subarray(0, 5).toString(), '%PDF-');
});

test('a waiting or failed payment has no receipt', async () => {
  for (const id of [43, 44]) {
    const res = await receiptOf(id);
    assert.equal(res.status, 409);
    assert.equal(res.body.error.code, 'NO_RECEIPT');
  }
});

test("another academy's payment is not found, and nothing is given without a login", async () => {
  assert.equal((await receiptOf(45)).status, 404);
  assert.equal((await request(app).get('/api/academy/payments/42/receipt')).status, 401);
});

test('the download refuses a missing, changed or ended pass, and a login used as one', async () => {
  const pass = passOf((await receiptOf(42)).body.path);
  const { purpose, paymentId, academyId } = jwt.decode(pass);
  const ended = jwt.sign({ purpose, paymentId, academyId }, config.jwtSecret, { expiresIn: -1 });
  const forged = jwt.sign({ purpose, paymentId, academyId }, 'another secret');
  for (const bad of [undefined, 'nonsense', ended, forged, login]) {
    const res = await download(bad);
    assert.equal(res.status, 410);
    assert.match(res.text, /tap Download receipt again/);
  }
  const { iat, exp } = jwt.decode(pass);
  assert.equal(exp - iat, 10 * 60);
});

test('the pass of a receipt is not a login', async () => {
  const pass = passOf((await receiptOf(42)).body.path);
  assert.equal((await receiptOf(42, pass)).status, 403);
});

test('the receipt says what the printed one on the owner website says', () => {
  const r = receiptContent({ payment: paid, plan });
  assert.equal(r.number, 'MT-R-000042');
  assert.equal(r.date, '1 Dec 2026');
  assert.deepEqual(r.from, ['ஸ்ரீ Abacus Academy', 'Ravi', '1 Main Road\nMadurai']);
  assert.equal(r.contact, '9876543210 · sri@abacus.test');
  assert.deepEqual(
    r.rows.map(({ label, value, small }) => [label, value, small]),
    [
      ['For', 'Renew · Standard', undefined],
      ['Plan', 'Standard, 1 Dec 2026 to 1 Jan 2027', undefined],
      ['Paid by', 'Razorpay', undefined],
      ['Reference', 'pay_test42', undefined],
      ['Amount paid', '₹1,180', '₹1,000 base + ₹180 GST (18%)'],
    ],
  );
});

test('a payment by hand with no plan and no GST split still has its receipt', () => {
  const byHand = {
    ...paid,
    method: 'manual',
    paid_by: 'bank_transfer',
    razorpay_payment_id: null,
    base_amount_paise: null,
    gst_paise: null,
  };
  const { rows } = receiptContent({ payment: byHand, plan: null });
  assert.deepEqual(
    rows.map(({ label, value, small }) => [label, value, small]),
    [
      ['For', 'Renew · Standard', undefined],
      ['Paid by', 'By hand · Bank transfer', undefined],
      ['Reference', '—', undefined],
      ['Amount paid', '₹1,180', undefined],
    ],
  );
});
