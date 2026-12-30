import test from 'node:test';
import assert from 'node:assert/strict';
import { checkEmail, checkPhone, phoneBox } from './validate.js';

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

test('phoneBox keeps the 10 digits of a pasted number, whatever is in front', () => {
  for (const pasted of ['919876543210', '+91 98765 43210', '09876543210', '98765-43210']) {
    assert.equal(phoneBox(pasted), '9876543210', pasted);
  }
});

test('phoneBox never cuts a number that is too long, so checkPhone can refuse it', () => {
  assert.equal(phoneBox('98765432109'), '98765432109');
  const found = {};
  checkPhone(found, 'phone', phoneBox('98765432109'));
  assert.equal(found.phone, 'Enter a 10-digit mobile number.');
});

test('phoneBox leaves a number starting with 91 alone while it is typed', () => {
  assert.equal(phoneBox('9198'), '9198');
  assert.equal(phoneBox('9198765432'), '9198765432');
});

test('checkEmail says whether it is missing or wrong', () => {
  const said = (value) => {
    const found = {};
    checkEmail(found, 'email', value);
    return found.email;
  };
  assert.equal(said(' '), 'Enter an email.');
  assert.equal(said('asha@example'), 'Enter an email like name@example.com.');
  assert.equal(said(' asha@example.com '), undefined);
});
