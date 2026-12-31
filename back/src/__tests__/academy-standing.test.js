// AOS26: fast tests for the Academy standing rules (spec #44, ticket #45). No DB.
// A fake "now" is passed in, so the tests never depend on today's date.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  asAcademy,
  assertCan,
  can,
  lockAcademyFor,
  planState,
  standingOf,
  standingOut,
} from '../services/academy.standing.js';

const NOW = new Date('2026-12-14T06:30:00Z');
const academy = (over = {}) => ({
  name: 'Sun Academy',
  status: 'active',
  plan_ends_at: '2027-01-14T06:30:00Z',
  login_paused_at: null,
  ...over,
});
const ACTIVE = academy();
const EXPIRED = academy({ plan_ends_at: '2026-12-10T00:00:00Z' }); // row still says 'active'
const NOT_PAID = academy({ status: 'pending_payment', plan_ends_at: null });

test('a plan whose end date has passed is expired, even though the row says active', () => {
  assert.equal(planState(EXPIRED, NOW), 'expired');
  assert.equal(planState(ACTIVE, NOW), 'active');
  assert.equal(planState(NOT_PAID, NOW), 'pending_payment');
  assert.equal(planState(academy({ status: 'expired' }), NOW), 'expired');
});

test('at the exact plan end time the academy is already expired (no grace, D-26)', () => {
  assert.equal(planState(academy({ plan_ends_at: NOW.toISOString() }), NOW), 'expired');
  assert.equal(planState(academy({ plan_ends_at: new Date(NOW.getTime() + 1000) }), NOW), 'active');
});

test('a paused login shows first, but the expiry rules still apply', () => {
  const pausedExpired = { ...EXPIRED, login_paused_at: '2026-12-01T00:00:00Z' };
  assert.equal(standingOf(pausedExpired, NOW), 'paused');
  assert.equal(can(pausedExpired, 'addStudent', NOW).ok, false);
});

// The spec #44 table, row by row: [action, Not paid yet, Active, Expired]
const TABLE = [
  ['addStudent', false, true, false],
  ['approveStudent', false, true, false],
  ['buyAddon', false, true, false],
  ['changePackageNow', false, true, false],
  ['sendAssessment', false, true, false],
  ['sendAnnouncement', false, true, false],
  ['renew', false, true, true],
  ['changeLimits', false, true, true],
  ['pauseLogin', false, true, true],
  ['editStudent', true, true, true],
  ['deleteStudent', true, true, true],
  ['recordFirstPayment', true, false, false],
];

for (const [action, notPaid, active, expired] of TABLE) {
  test(`${action}: not paid ${notPaid}, active ${active}, expired ${expired}`, () => {
    assert.equal(can(NOT_PAID, action, NOW).ok, notPaid);
    assert.equal(can(ACTIVE, action, NOW).ok, active);
    assert.equal(can(EXPIRED, action, NOW).ok, expired);
  });
}

test('a refusal says why and what to do', () => {
  const no = can(EXPIRED, 'addStudent', NOW);
  assert.equal(no.code, 'NOT_ACTIVE');
  assert.match(
    no.reason,
    /Sun Academy can't add students: its plan ended on 10 Dec 2026\. Renew the plan first\./,
  );
  assert.equal(can(NOT_PAID, 'addStudent', NOW).code, 'NOT_STARTED');
});

test('assertCan throws the API 409 error with the field', () => {
  assert.throws(
    () => assertCan(EXPIRED, 'addStudent', { now: NOW, field: 'academyId' }),
    (err) => err.status === 409 && err.code === 'NOT_ACTIVE' && err.field === 'academyId',
  );
  assert.doesNotThrow(() => assertCan(ACTIVE, 'addStudent', { now: NOW }));
});

test('standingOut sends the standing and every answer for the website', () => {
  const out = standingOut(EXPIRED, NOW);
  assert.equal(out.standing, 'expired');
  assert.equal(out.standingWords, 'Expired');
  assert.equal(out.actions.addStudent.ok, false);
  assert.match(out.actions.addStudent.reason, /Renew the plan first/);
  assert.deepEqual(out.actions.renew, { ok: true });
});

// The website used to guess it from "can't add students", which a full Academy can't either.
test('planEnded is about the plan only: not a full Academy, and also while its login is paused', () => {
  const full = { ...ACTIVE, student_limit: 5, students_used: 5 };
  assert.equal(can(full, 'addStudent', NOW).code, 'STUDENT_LIMIT');
  assert.equal(standingOut(full, NOW).planEnded, false);
  assert.equal(standingOut({ ...EXPIRED, login_paused_at: NOW }, NOW).planEnded, true);
  assert.equal(standingOut(NOT_PAID, NOW).planEnded, false);
});

test('an unknown action is a programming mistake', () => {
  assert.throws(() => can(ACTIVE, 'flyToMoon', NOW), /Unknown academy action/);
});

// ---- lockAcademyFor and the Academy app's words (architecture review #3) ----

function fakeClient(row) {
  const calls = [];
  return {
    calls,
    async query(sql, params) {
      calls.push({ sql, params });
      return { rows: row ? [row] : [] };
    },
  };
}

test('lockAcademyFor loads and locks the row, then asks can() for the action', async () => {
  const client = fakeClient(ACTIVE);
  const row = await lockAcademyFor(client, 7, { action: 'sendAssessment', columns: ['a.credits_total'] });
  assert.equal(row, ACTIVE);
  assert.match(
    client.calls[0].sql,
    /a\.name, a\.status, a\.plan_ends_at, a\.login_paused_at, a\.credits_total/,
  );
  assert.match(client.calls[0].sql, /FOR UPDATE$/);
  assert.deepEqual(client.calls[0].params, [7]);

  const shared = fakeClient(ACTIVE);
  await lockAcademyFor(shared, 7, { action: 'changeLevel', lock: 'share' });
  assert.match(shared.calls[0].sql, /FOR SHARE$/);

  const whole = fakeClient(ACTIVE);
  await lockAcademyFor(whole, 7, { columns: ['a.*'] });
  assert.match(whole.calls[0].sql, /^SELECT a\.\* FROM academies a/);
});

test('lockAcademyFor refuses in the owner words, or the app words for audience academy', async () => {
  await assert.rejects(lockAcademyFor(fakeClient(EXPIRED), 7, { action: 'sendAssessment', now: NOW }), {
    code: 'NOT_ACTIVE',
    message: /Renew the plan first/,
  });
  await assert.rejects(
    lockAcademyFor(fakeClient(EXPIRED), 7, { action: 'sendAssessment', now: NOW, audience: 'academy' }),
    {
      code: 'NOT_ACTIVE',
      message: "Your plan has ended, so you can't send tests. Renew your plan to keep going.",
    },
  );
  await assert.rejects(lockAcademyFor(fakeClient(null), 7), { status: 404, code: 'NOT_FOUND' });
});

test('asAcademy puts a deeper refusal in the app words, with the words it was given', async () => {
  await assert.rejects(
    asAcademy(async () => assertCan(EXPIRED, 'changeLevel', { now: NOW }), 'promote students'),
    { message: "Your plan has ended, so you can't promote students. Renew your plan to keep going." },
  );
  await assert.rejects(
    asAcademy(async () => assertCan(EXPIRED, 'changeLevel', { now: NOW })),
    { message: "Your plan has ended, so you can't change levels. Renew your plan to keep going." },
  );
});
