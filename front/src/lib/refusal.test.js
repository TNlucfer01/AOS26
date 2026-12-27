// AOS26: what happens around a form's button: which box gets the cursor after
// a refusal, and when closing asks first.
import test from 'node:test';
import assert from 'node:assert/strict';
import { showRefusal } from './showRefusal.js';
import { isTypedBox } from './typedBox.js';

/** A form with these parts on it, noting what is done to each. */
function formWith(parts) {
  const done = [];
  const part = (name) => ({
    scrollIntoView: () => done.push(`${name} in view`),
    focus: () => done.push(`cursor in ${name}`),
  });
  const found = {
    '[aria-invalid="true"]': parts.includes('box') ? part('box') : null,
    '[data-refusal]': parts.includes('message') ? part('message') : null,
  };
  return { done, form: { querySelector: (selector) => found[selector] } };
}

test('the first box with a mistake gets the cursor, even with a message above it', () => {
  const { form, done } = formWith(['box', 'message']);
  showRefusal(form);
  assert.deepEqual(done, ['box in view', 'cursor in box']);
});

test('a refusal that names no box is scrolled into view', () => {
  const { form, done } = formWith(['message']);
  showRefusal(form);
  assert.deepEqual(done, ['message in view']);
});

test('nothing refused: nothing moves', () => {
  const { form, done } = formWith([]);
  showRefusal(form);
  assert.deepEqual(done, []);
});

test('only typed text is worth a question before closing', () => {
  for (const type of ['text', 'email', 'tel', 'number', 'password', 'date']) {
    assert.equal(isTypedBox({ tagName: 'INPUT', type }), true, type);
  }
  assert.equal(isTypedBox({ tagName: 'TEXTAREA', type: 'textarea' }), true);
  for (const type of ['checkbox', 'radio', 'file', 'search']) {
    assert.equal(isTypedBox({ tagName: 'INPUT', type }), false, type);
  }
  assert.equal(isTypedBox({ tagName: 'SELECT', type: 'select-one' }), false);
});
