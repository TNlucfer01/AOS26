// AOS26: what a payment recorded by hand can be for (D-25).
import test from 'node:test';
import assert from 'node:assert/strict';
import { paysForChoices } from './paysFor.js';

const waiting = { id: 7, status: 'pending', description: 'Renewal · Bright', amountPaise: 11800 };
const facts = {
  payments: [waiting, { ...waiting, id: 8, status: 'paid' }],
  addons: [
    { id: 1, name: '10 students', isOffered: true, priceWithGstPaise: 23600 },
    { id: 2, name: 'Old one', isOffered: false, priceWithGstPaise: 23600 },
  ],
};
const values = (buyAddon) => paysForChoices({ ...facts, buyAddon }).map((c) => c.value);

test('its waiting payments and the add-ons on sale', () => {
  assert.deepEqual(values({ ok: true }), ['', 'payment:7', 'addon:1']);
});

test('no add-on once its plan has ended: the server would refuse it', () => {
  assert.deepEqual(values({ ok: false, reason: 'Its plan ended.' }), ['', 'payment:7']);
});
