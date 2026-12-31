// AOS26: Academy app Home tiles and plan standing (app ticket #6). The pure
// summary is checked with a fake clock; the route is called the way the
// Flutter app does, with a pretend store (seam 1).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../app.js';
import { signToken } from '../middlewares/auth.js';
import { academyHomeStore } from '../models/academyHome.model.js';
import { sessionLookups } from '../services/session.service.js';
import { homeSummary } from '../services/academy.home.js';

const NOW = new Date('2027-01-05T06:30:00Z'); // noon in India
const days = (n) => new Date(NOW.getTime() + n * 24 * 60 * 60 * 1000);

function row(extra = {}) {
  return {
    id: 1,
    name: 'Academy 1',
    status: 'active',
    plan_ends_at: days(30),
    student_limit: 50,
    credits_total: 200,
    credits_used: 35,
    students_used: '12', // count(*) comes back as text from pg
    ...extra,
  };
}

test('tiles: students used out of the limit, credits left and the end date', () => {
  const home = homeSummary(row(), NOW);
  assert.equal(home.studentsUsed, 12);
  assert.equal(home.studentLimit, 50);
  assert.equal(home.creditsLeft, 165);
  assert.equal(home.creditsTotal, 200);
  assert.equal(home.planEndsAt, days(30).toISOString());
  assert.equal(home.standing, 'active');
  assert.equal(home.planWarning, null, 'no warning a month out');
  assert.equal(home.expiredMessage, null);
});

test('the plan warning starts 7 days before the end', () => {
  assert.equal(homeSummary(row({ plan_ends_at: days(8) }), NOW).planWarning, null);
  const seven = homeSummary(row({ plan_ends_at: days(7) }), NOW);
  assert.match(seven.planWarning, /^Your plan ends in 7 days, on 12 Jan 2027\./);
  assert.equal(seven.daysLeft, 7);
});

test('the days left follow the calendar in India, like the date beside them', () => {
  const at = (now, ends) => homeSummary(row({ plan_ends_at: new Date(ends) }), new Date(now));
  const lastSecond = '2026-12-31T23:59:59+05:30';
  const today = at('2026-12-31T09:00:00+05:30', lastSecond);
  assert.match(today.planWarning, /^Your plan ends today, on 31 Dec 2026\./);
  assert.equal(today.daysLeft, 0);
  assert.match(
    at('2026-12-30T23:59:00+05:30', lastSecond).planWarning,
    /^Your plan ends tomorrow, on 31 Dec/,
  );
  assert.match(
    at('2027-01-01T09:00:00+05:30', '2027-01-03T23:59:59+05:30').planWarning,
    /ends in 2 days, on 3 Jan/,
  );
});

test('after the end: expired, with the end date and no warning', () => {
  const home = homeSummary(row({ plan_ends_at: days(-2) }), NOW);
  assert.equal(home.standing, 'expired');
  assert.equal(home.planWarning, null);
  assert.match(home.expiredMessage, /^Your plan ended on 3 Jan 2027\. Renew/);
  assert.equal(home.daysLeft, 0);
});

test('credits left never goes below zero', () => {
  assert.equal(homeSummary(row({ credits_used: 250 }), NOW).creditsLeft, 0);
});

// ---- the route --------------------------------------------------------------

const rows = new Map([
  [1, row()],
  [2, row({ id: 2, name: 'Academy 2', students_used: '3', student_limit: 10 })],
]);
academyHomeStore.summaryRow = async (id) => rows.get(id);
sessionLookups.academy = async () => new Date('2026-01-01T00:00:00Z');

const app = createApp();
const tokenFor = (id) => signToken({ sub: String(id), role: 'academy', academyId: id }, null);

test('GET /api/academy/home answers for the logged-in academy', async () => {
  const res = await request(app)
    .get('/api/academy/home')
    .set('Authorization', `Bearer ${tokenFor(1)}`);
  assert.equal(res.status, 200);
  assert.equal(res.body.home.academyName, 'Academy 1');
  assert.equal(res.body.home.studentsUsed, 12);
});

test("tenant isolation: academy 2's token only ever gets academy 2's tiles", async () => {
  const res = await request(app)
    .get('/api/academy/home?academyId=1')
    .set('Authorization', `Bearer ${tokenFor(2)}`);
  assert.equal(res.body.home.academyName, 'Academy 2');
  assert.equal(res.body.home.studentLimit, 10);
});

test('home needs an academy login', async () => {
  assert.equal((await request(app).get('/api/academy/home')).status, 401);
  const owner = signToken({ sub: 'x', role: 'owner' });
  assert.equal(
    (await request(app).get('/api/academy/home').set('Authorization', `Bearer ${owner}`)).status,
    403,
  );
});
