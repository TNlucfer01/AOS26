// AOS26: what happened to a message, said once on the server (card 31, D-74).

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { messageResultOut } from '../services/messageResult.js';

const RESULTS = [
  [{ channel: 'email', to: 'asha@example.com', status: 'sent' }, 'Email sent to asha@example.com.'],
  [{ channel: 'whatsapp', to: '98765 43210', status: 'sent' }, 'WhatsApp sent to 98765 43210.'],
  [
    { channel: 'email', to: null, status: 'skipped', error: 'No address saved for this.' },
    'Email not sent: no email is saved.',
  ],
  [
    { channel: 'whatsapp', to: null, status: 'skipped', error: 'No address saved for this.' },
    'WhatsApp not sent: no number is saved.',
  ],
  // The provider's own "Not sent:" is not said twice.
  [
    {
      channel: 'whatsapp',
      to: '98765 43210',
      status: 'failed',
      error: "Not sent: WhatsApp isn't set up yet.",
    },
    "WhatsApp not sent: WhatsApp isn't set up yet.",
  ],
  [
    { channel: 'email', to: 'a@b.co', status: 'failed', error: 'Email not sent: MAIL_FROM is empty.' },
    'Email not sent: MAIL_FROM is empty.',
  ],
  [
    { channel: 'email', to: 'a@b.co', status: 'failed', error: 'Mailbox not found' },
    'Email not sent: Mailbox not found.',
  ],
  [{ channel: 'email', to: 'a@b.co', status: 'failed' }, 'Email not sent.'],
  [
    { channel: 'email', to: 'a@b.co', status: 'skipped', error: 'Already sent.' },
    'Email not sent: Already sent.',
  ],
];

test('every result has its words', () => {
  for (const [result, words] of RESULTS) assert.equal(messageResultOut(result).words, words);
});

test('the code stays beside the words, with null when there is no reason', () => {
  assert.deepEqual(messageResultOut({ channel: 'email', to: 'a@b.co', status: 'failed' }), {
    channel: 'email',
    to: 'a@b.co',
    status: 'failed',
    error: null,
    words: 'Email not sent.',
  });
});
