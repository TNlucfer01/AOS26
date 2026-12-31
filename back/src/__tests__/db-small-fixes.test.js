// AOS26: small bugs of the Dec 31 review, on a real database: codes shown to
// people, a draft competition, and two things done in the same moment.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { skip, testWorld } from './helpers/world.js';

let world;
let owner;
let academy;

before(async () => {
  if (skip) return;
  world = await testWorld('SMALL');
  owner = world.asOwner(await world.owner());
  academy = await world.academy();
});
after(() => world?.close());

test('a competition still being written is not there for an academy', { skip }, async () => {
  const draft = await world.insert('competitions', {
    public_code: world.stamp,
    name: `Draft ${world.stamp}`,
    question_count: 1,
    time_limit_minutes: 30,
    seats: 10,
    fee_per_student_paise: 11800,
    exam_opens_at: '2027-02-01T04:30:00Z',
    exam_closes_at: '2027-02-01T06:30:00Z',
    status: 'draft',
  });
  const app = world.asAcademy(academy);
  const student = await world.student(academy);
  const register = await app.post(`/competitions/${draft}/registrations`, {
    registrations: [{ studentId: student, slot: 10 }],
  });
  const pay = await app.post(`/competitions/${draft}/pay`, { registrationIds: [1] });
  assert.deepEqual([register.status, pay.status], [404, 404], JSON.stringify([register.body, pay.body]));
});

test('approving an inactive student says so in words', { skip }, async () => {
  const gone = await world.student(academy, { status: 'archived', archived_at: new Date() });
  const res = await owner.post(`/students/${gone}/approve`);
  assert.equal(res.status, 409, JSON.stringify(res.body));
  assert.equal(
    res.body.error.message,
    'Only a student waiting for approval can be approved. This one is inactive.',
  );
});

test('the CSV files say the words of the pages, not the codes', { skip }, async () => {
  const paid = { academy_id: academy, purpose: 'addon', amount_paise: 11800, method: 'manual' };
  await world.insert('payments', {
    ...paid,
    status: 'paid',
    paid_by: 'bank_transfer',
    paid_at: new Date(),
    recorded_by_owner_id: await world.owner(),
  });
  await world.insert('payments', { ...paid, status: 'pending' });
  const { text } = await owner.get(`/payments/export.csv?academyId=${academy}`);
  assert.match(text, /By hand,Bank transfer,Paid/);
  assert.match(text, /,Waiting,/);
  assert.doesNotMatch(text, /bank_transfer|pending|manual/);

  const waiting = await world.academy({ status: 'pending_payment', plan_ends_at: null });
  const { rows } = await world.query('SELECT name FROM academies WHERE id = $1', [waiting]);
  const line = (await owner.get('/academies/export.csv')).text
    .split('\n')
    .find((l) => l.startsWith(rows[0].name));
  assert.doesNotMatch(line, /pending_payment/);
});

test('two packages retired in the same moment can not both go', { skip }, async () => {
  // Only these two are on offer meanwhile.
  const others = (await world.query('SELECT id FROM packages WHERE retired_at IS NULL')).rows.map(
    (p) => p.id,
  );
  await world.query('UPDATE packages SET retired_at = now() WHERE id = ANY($1)', [others]);
  try {
    for (let round = 0; round < 10; round += 1) {
      const ids = [];
      for (const name of [`One${round}`, `Two${round}`]) {
        const made = await owner.post('/packages', {
          name: `${name} ${world.stamp}`,
          pricePerMonthPaise: 100000,
          studentLimit: 50,
          creditsPerMonth: 100,
        });
        assert.equal(made.status, 201, JSON.stringify(made.body));
        ids.push(made.body.package.id);
      }
      const answers = await Promise.all(ids.map((id) => owner.post(`/packages/${id}/retire`)));
      assert.deepEqual(answers.map((a) => a.status).sort(), [200, 409]);
      await world.query('UPDATE packages SET retired_at = coalesce(retired_at, now()) WHERE id = ANY($1)', [
        ids,
      ]);
    }
  } finally {
    await world.query('UPDATE packages SET retired_at = NULL WHERE id = ANY($1)', [others]);
  }
});
