// AOS26: what the Add / Edit student form sends.
import test from 'node:test';
import assert from 'node:assert/strict';
import { studentToBody } from './studentForm.js';

const form = {
  academyId: '7',
  name: 'Anu',
  fatherName: 'Kumar',
  motherName: 'Devi',
  parentPhone: '9876543210',
  whatsapp: '9876543210',
  email: 'anu@example.com',
  level: '0',
};

test('adding a student sends the Level and the academy', () => {
  const body = studentToBody(form, null);
  assert.deepEqual([body.level, body.academyId], [0, 7]);
});

test('editing the details says nothing about the Level', () => {
  const body = studentToBody(form, { level: 0 });
  assert.equal(body.name, 'Anu');
  assert.ok(!('level' in body) && !('fromLevel' in body) && !('academyId' in body));
});

test('correcting the Level says which Level the form showed', () => {
  const body = studentToBody({ ...form, level: '3' }, { level: 0 });
  assert.deepEqual([body.level, body.fromLevel], [3, 0]);
});
