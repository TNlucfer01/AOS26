import test from 'node:test';
import assert from 'node:assert/strict';
import { checkPhone } from './validate.js';

test('checkPhone accepts any 10-digit number and formatted variants', () => {
  for (const value of ['9876543210', '0123456789', '5555555555', '98765 43210', '+91 98765-43210']) {
    const found = {};
    checkPhone(found, 'phone', value);
    assert.deepEqual(found, {}, `expected ${value} to be valid`);
  }
});

test('checkPhone rejects fewer than 10, more than 10, or non-digit values', () => {
  for (const value of ['123456789', '12345678901', '987654321012', '98765abcde', '']) {
    const found = {};
    checkPhone(found, 'phone', value);
    assert.equal(found.phone, 'Enter a 10-digit mobile number.', `expected ${value} to be rejected`);
  }
});

test('checkPhone allows empty when required is false, but still validates non-empty', () => {
  const emptyFound = {};
  checkPhone(emptyFound, 'phone', '', { required: false });
  checkPhone(emptyFound, 'whatsapp', '   ', { required: false });
  assert.deepEqual(emptyFound, {});

  const badFound = {};
  checkPhone(badFound, 'phone', '12345', { required: false });
  assert.equal(badFound.phone, 'Enter a 10-digit mobile number.');
});
