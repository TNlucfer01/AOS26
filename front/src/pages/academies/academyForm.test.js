// AOS26: the checks on the academy's boxes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { academyToBody, EMPTY_ACADEMY } from './academyForm.js';

test('every empty box is named at once', () => {
  const [, found] = academyToBody(EMPTY_ACADEMY, { withPlan: false });
  assert.deepEqual(Object.keys(found).sort(), ['email', 'name', 'ownerName', 'phone']);
});

test('a filled form has no mistakes, and "same as mobile" copies the phone', () => {
  const form = {
    ...EMPTY_ACADEMY,
    name: 'Bright Abacus',
    ownerName: 'Meena',
    phone: '9876543210',
    email: 'meena@example.com',
  };
  const [body, found] = academyToBody(form, { withPlan: false });
  assert.deepEqual(found, {});
  assert.equal(body.whatsapp, '9876543210');
});
