// AOS26: one press, many academies (D-103).
import test from 'node:test';
import assert from 'node:assert/strict';
import { sendToAll, sentToAllToast } from './sendToAll.js';

const list = (n) => Array.from({ length: n }, (_, i) => ({ id: i + 1, name: `A${i + 1}` }));
const went = [{ status: 'sent', words: 'Email sent.' }];

test('everybody gets one, never more than 4 at the same time', async () => {
  let busy = 0;
  let most = 0;
  const asked = [];
  const results = await sendToAll(list(11), async ({ id }) => {
    asked.push(id);
    busy += 1;
    most = Math.max(most, busy);
    await new Promise((resolve) => setTimeout(resolve, 1));
    busy -= 1;
    return went;
  });
  assert.equal(most, 4);
  assert.deepEqual(asked, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
  assert.equal(sentToAllToast(results), 'Sent to 11 academies.');
});

test('one that fails does not stop the rest, and is named', async () => {
  const results = await sendToAll(list(3), async ({ id }) => {
    if (id === 1) throw new Error('No internet.');
    return id === 2 ? [{ status: 'failed', words: 'Email not sent.' }] : went;
  });
  assert.deepEqual(
    results.map((r) => r.words),
    ['No internet.', 'Email not sent.', null],
  );
  const said = sentToAllToast(results);
  assert.ok(said instanceof Error);
  assert.equal(said.message, 'Sent to 1 of 3 academies. Not reached: A1, A2.');
});

test('the same reason for all is said once', () => {
  const results = list(2).map((target) => ({ target, words: 'Email not sent: no service.' }));
  assert.equal(
    sentToAllToast(results).message,
    'Sent to 0 of 2 academies. Not reached: A1, A2. Email not sent: no service.',
  );
});

test('one that went out on one of its ways was reached', async () => {
  const results = await sendToAll(list(1), async () => [
    { status: 'failed', words: 'Email not sent.' },
    ...went,
  ]);
  assert.equal(sentToAllToast(results), 'Sent to 1 academy.');
});
