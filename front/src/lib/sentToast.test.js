// AOS26: the message after something was sent.
import test from 'node:test';
import assert from 'node:assert/strict';
import { sentToast } from './sentToast.js';

const email = { status: 'sent', words: 'Email sent to asha@example.com.' };
const whatsapp = { status: 'skipped', words: 'WhatsApp not sent: no number is saved.' };

test('something went out: the words of each, as a plain message', () => {
  assert.equal(
    sentToast([email, whatsapp], 'Bright Abacus: '),
    'Bright Abacus: Email sent to asha@example.com. WhatsApp not sent: no number is saved.',
  );
});

test('nothing went out: a failure, with the same words', () => {
  const said = sentToast([whatsapp]);
  assert.ok(said instanceof Error);
  assert.equal(said.message, 'WhatsApp not sent: no number is saved.');
});
