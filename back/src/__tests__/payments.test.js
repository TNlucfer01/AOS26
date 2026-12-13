// AOS26: M06 owner payments API tests (purpose filter and revenue breakdown).
// Stubs planStore so these run anywhere with `npm test --prefix back`.

import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../app.js';
import { signToken } from '../middlewares/auth.js';
import { sessionLookups } from '../services/session.service.js';
import { planStore } from '../models/plan.model.js';

const OWNER = '55555555-5555-4555-8555-555555555555';
sessionLookups.owner = async (id) => (id === OWNER ? new Date('2026-01-01T00:00:00Z') : undefined);
const ownerToken = signToken({ sub: OWNER, role: 'owner' });
const app = createApp();
const get = (path) => request(app).get(`/api/owner${path}`).set('Authorization', `Bearer ${ownerToken}`);

let lastListFilter;
let lastRevenueFilter;

beforeEach(() => {
  lastListFilter = null;
  lastRevenueFilter = null;
  planStore.listPayments = async (f) => {
    lastListFilter = f;
    return { rows: [], total: 0, paidPaise: 0 };
  };
  planStore.moneyReceived = async () => 0;
  planStore.revenue = async (r) => {
    lastRevenueFilter = r;
    return {
      points: [{ start: r.from, paise: 150000, count: 2 }],
      packagesPaise: 100000,
      addonsPaise: 50000,
    };
  };
});

test('GET /api/owner/payments forwards purpose filter (packages, addons, competition_fee) and ignores all/unknown', async () => {
  let res = await get('/payments?purpose=packages');
  assert.equal(res.status, 200);
  assert.equal(lastListFilter.purpose, 'packages');

  res = await get('/payments?purpose=addons');
  assert.equal(res.status, 200);
  assert.equal(lastListFilter.purpose, 'addons');

  res = await get('/payments?purpose=competition_fee');
  assert.equal(res.status, 200);
  assert.equal(lastListFilter.purpose, 'competition_fee');

  res = await get('/payments?purpose=all');
  assert.equal(res.status, 200);
  assert.equal(lastListFilter.purpose, undefined);

  res = await get('/payments/export.csv?purpose=addons');
  assert.equal(res.status, 200);
  assert.equal(lastListFilter.purpose, 'addons');
});

test('GET /api/owner/payments/revenue returns packagesPaise and addonsPaise scoped to range and academyId', async () => {
  const res = await get('/payments/revenue?range=7d&academyId=42');
  assert.equal(res.status, 200);
  assert.equal(lastRevenueFilter.range, '7d');
  assert.equal(lastRevenueFilter.academyId, 42);
  assert.equal(res.body.totalPaise, 150000);
  assert.equal(res.body.count, 2);
  assert.equal(res.body.packagesPaise, 100000);
  assert.equal(res.body.addonsPaise, 50000);
});
