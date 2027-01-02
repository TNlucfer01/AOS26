// AOS26: the login link of a Student login message (D-106).
import test from 'node:test';
import assert from 'node:assert/strict';
import { loginKeyIn, openAppAddress } from './loginLink.js';

test('finds the key after the #, and nothing else', () => {
  assert.equal(loginKeyIn('#login=aa-1.b_b.cc'), 'aa-1.b_b.cc');
  for (const hash of ['', '#', '#login=', '#login=abc', '#other=a.b.c', '#login=a.b.c;package=x']) {
    assert.equal(loginKeyIn(hash), null, hash);
  }
});

test('opens the Student app, and only that one', () => {
  const address = openAppAddress('a.b.c');
  assert.match(address, /^intent:\/\/login\?key=a\.b\.c#Intent;/);
  assert.match(address, /;scheme=aos26student;package=com\.markitech\.aos_student_app;end$/);
});
