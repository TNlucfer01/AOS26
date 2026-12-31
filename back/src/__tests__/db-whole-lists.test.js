// AOS26: a list that is not split into pages is whole (review of 31 Dec 2026,
// card 25): the two CSV files, and the Academy app's Students and Promote.
// Needs a real, migrated Postgres.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

import { skip, testWorld } from './helpers/world.js';

let w;
let owner;
let academyId;

before(async () => {
  if (skip) return;
  w = await testWorld('whole');
  owner = w.asOwner(await w.owner());
  academyId = await w.academy({ student_limit: 6000 });
});
after(() => w?.close());

const addStudents = (from, to) =>
  w.query(
    `INSERT INTO students (academy_id, name, father_name, mother_name, parent_phone, whatsapp, level, roll_no, status)
     SELECT $1, 'Student ' || n, 'F', 'M', '9000000000', '9000000000', 2, $2 || n, 'waiting_approval'
       FROM generate_series($3::int, $4::int) n`,
    [academyId, `${w.stamp}R`, from, to],
  );
const lines = (res) => res.text.trim().split('\n').length - 1; // without the header

test('the Academy app gets all 501 students, on Students and on Promote', { skip }, async () => {
  await addStudents(1, 501);
  const academy = w.asAcademy(academyId);
  const students = (await academy.get('/students?status=waiting_approval')).body;
  assert.equal(students.total, 501);
  assert.equal(students.students.length, 501);

  await w.query(`UPDATE students SET status = 'active' WHERE academy_id = $1`, [academyId]);
  const { data } = (await academy.get('/promote')).body;
  assert.equal(data.length, 501);
  const promoted = await academy.post('/promote', {
    studentIds: data.map((s) => s.id),
    reason: 'They all finished the book.',
  });
  assert.equal(promoted.body.promoted?.length, 501, JSON.stringify(promoted.body).slice(0, 200));
});

test('the Students file has every student, also past 5,000', { skip }, async () => {
  await addStudents(502, 5001);
  const file = await owner.get(`/students/export.csv?academyId=${academyId}`);
  assert.equal(lines(file), 5001);
});

test('the Payments file has every payment, also past 1,000', { skip }, async () => {
  await w.query(
    `INSERT INTO payments (academy_id, purpose, amount_paise, method, status, paid_at, razorpay_order_id)
     SELECT $1, 'addon', 11800, 'razorpay', 'paid', now(), $2 || n FROM generate_series(1, 1001) n`,
    [academyId, w.stamp],
  );
  const file = await owner.get(`/payments/export.csv?academyId=${academyId}`);
  assert.equal(lines(file), 1001);
});
