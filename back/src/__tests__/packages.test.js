// AOS26: M05 packages and add-ons tests. Pretend tables in memory stand in
// for Postgres, so these run anywhere with `npm test`.

import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../app.js';
import { signToken } from '../middlewares/auth.js';
import { sessionLookups } from '../services/session.service.js';
import { packageStore } from '../models/package.model.js';

const OWNER = '55555555-5555-4555-8555-555555555555';
sessionLookups.owner = async (id) => (id === OWNER ? new Date('2026-01-01T00:00:00Z') : undefined);
const ownerToken = signToken({ sub: OWNER, role: 'owner' });

let packages;
let addons;

beforeEach(() => {
  // Like a fresh seed: names only, no prices or limits yet.
  packages = [1, 2, 3].map((n) => ({
    id: n,
    sort_order: n,
    name: ['Basic', 'Standard', 'Pro'][n - 1],
    price_per_month_paise: null,
    student_limit: null,
    credits_per_month: null,
    academies_using: 0,
  }));
  addons = [];
});

Object.assign(packageStore, {
  async listPackages() {
    return packages;
  },
  async listAddons() {
    return addons;
  },
  // Copies, like real query results, so later edits don't change them.
  async findPackage(id) {
    const row = packages.find((p) => p.id === id);
    return row && { ...row };
  },
  async findAddon(id) {
    const row = addons.find((a) => a.id === id);
    return row && { ...row };
  },
  async updatePackage(id, p) {
    const row = packages.find((x) => x.id === id);
    Object.assign(row, {
      name: p.name,
      price_per_month_paise: p.pricePerMonthPaise,
      student_limit: p.studentLimit,
      credits_per_month: p.creditsPerMonth,
    });
    return row;
  },
  async createAddon(a) {
    const row = {
      id: addons.length + 1,
      name: a.name,
      price_paise: a.pricePaise,
      extra_students: a.extraStudents,
      extra_credits: a.extraCredits,
      is_offered: a.isOffered,
      academies_using: 0,
    };
    addons.push(row);
    return row;
  },
  async updateAddon(id, a) {
    const row = addons.find((x) => x.id === id);
    if (!row) return undefined;
    Object.assign(row, {
      name: a.name,
      price_paise: a.pricePaise,
      extra_students: a.extraStudents,
      extra_credits: a.extraCredits,
      is_offered: a.isOffered,
    });
    return row;
  },
});

const app = createApp();
const asOwner = (req) => req.set('Authorization', `Bearer ${ownerToken}`);
const basic = { name: 'Basic', pricePerMonthPaise: 99900, studentLimit: 50, creditsPerMonth: 500 };

test('packages need an owner login', async () => {
  const res = await request(app).get('/api/owner/packages');
  assert.equal(res.status, 401);
});

test('lists the 3 packages and the add-ons', async () => {
  const res = await asOwner(request(app).get('/api/owner/packages'));
  assert.equal(res.status, 200);
  assert.deepEqual(
    res.body.packages.map((p) => p.name),
    ['Basic', 'Standard', 'Pro'],
  );
  assert.equal(res.body.packages[0].pricePerMonthPaise, null);
  assert.deepEqual(res.body.addons, []);
});

test('the owner can set a package price and limits', async () => {
  const res = await asOwner(request(app).put('/api/owner/packages/1').send(basic));
  assert.equal(res.status, 200);
  assert.equal(res.body.package.studentLimit, 50);
  assert.equal(res.body.package.creditsPerMonth, 500);
  assert.equal(res.body.package.priceWithGstPerMonthPaise, 117882);
  assert.equal(res.body.package.gstPerMonthPaise, 17982);
  assert.equal(res.body.academiesKeepingOldPrice, 0);
});

test('a price change says how many academies keep the old price', async () => {
  Object.assign(packages[0], { price_per_month_paise: 80000, academies_using: 4 });
  const res = await asOwner(request(app).put('/api/owner/packages/1').send(basic));
  assert.equal(res.body.academiesKeepingOldPrice, 4);
});

test('package checks name the wrong field', async () => {
  const cases = [
    [{ ...basic, name: '  ' }, 'name'],
    [{ ...basic, pricePerMonthPaise: -1 }, 'pricePerMonthPaise'],
    [{ ...basic, studentLimit: 0 }, 'studentLimit'],
    [{ ...basic, creditsPerMonth: 2.5 }, 'creditsPerMonth'],
  ];
  for (const [body, field] of cases) {
    const res = await asOwner(request(app).put('/api/owner/packages/1').send(body));
    assert.equal(res.status, 400, field);
    assert.equal(res.body.error.field, field);
  }
});

test('an unknown package is 404', async () => {
  const res = await asOwner(request(app).put('/api/owner/packages/9').send(basic));
  assert.equal(res.status, 404);
});

test('the owner can add, edit and hide a credit top-up', async () => {
  const add = await asOwner(
    request(app)
      .post('/api/owner/addons')
      .send({ name: '500 credits', pricePaise: 50000, extraCredits: 500 }),
  );
  assert.equal(add.status, 201);
  assert.equal(add.body.addon.extraCredits, 500);
  assert.equal(add.body.addon.extraStudents, 0);
  assert.equal(add.body.addon.isOffered, true);
  assert.equal(add.body.addon.priceWithGstPaise, 59000);
  assert.equal(add.body.addon.gstPaise, 9000);

  const hide = await asOwner(
    request(app)
      .put(`/api/owner/addons/${add.body.addon.id}`)
      .send({ name: '500 credits', pricePaise: 45000, extraCredits: 500, isOffered: false }),
  );
  assert.equal(hide.status, 200);
  assert.equal(hide.body.addon.isOffered, false);
  assert.equal(hide.body.addon.pricePaise, 45000);
});

test('an add-on must give something', async () => {
  const res = await asOwner(
    request(app).post('/api/owner/addons').send({ name: 'Nothing', pricePaise: 100 }),
  );
  assert.equal(res.status, 400);
  assert.equal(res.body.error.code, 'EMPTY_ADDON');
});

test('an unknown add-on is 404', async () => {
  const res = await asOwner(
    request(app).put('/api/owner/addons/9').send({ name: 'X', pricePaise: 1, extraCredits: 1 }),
  );
  assert.equal(res.status, 404);
});
