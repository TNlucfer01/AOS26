// AOS26: where a login goes, in words.
import test from 'node:test';
import assert from 'node:assert/strict';
import { channelWords } from './loginChannels.js';

test('one channel or both', () => {
  assert.equal(channelWords(['whatsapp']), 'WhatsApp');
  assert.equal(channelWords(['email', 'whatsapp']), 'email and WhatsApp');
});
