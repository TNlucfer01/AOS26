// AOS26: api() and download() in a page without a browser: both notice that the
// login has ended, and say the same when offline.
import { test, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

let client;
let signals;
let answer;
before(async () => {
  // Vite fills in import.meta.env; here the file is read with an empty one.
  const source = await readFile(new URL('./client.js', import.meta.url), 'utf8');
  const code = source
    .replace('import.meta.env.VITE_API_URL', "''")
    .replace("'./request.js'", `'${new URL('./request.js', import.meta.url).href}'`);
  client = await import(`data:text/javascript,${encodeURIComponent(code)}`);
  const page = new EventTarget();
  globalThis.window = page;
  page.addEventListener('aos26:logged-out', () => signals.push('login asked'));
  globalThis.fetch = async () => answer();
});
beforeEach(() => {
  signals = [];
});

const calls = {
  api: () => client.api('/api/owner/payments'),
  download: () => client.download('/api/owner/payments/export', 'payments.csv'),
};
const json = (status, body) => () => new Response(JSON.stringify(body), { status });

for (const [name, call] of Object.entries(calls)) {
  test(`${name}: a login that has ended is asked for, and the call goes again`, async () => {
    answer = json(401, { error: { code: 'SESSION_EXPIRED', message: 'Your session has ended.' } });
    const outcome = assert.rejects(call(), { status: 409, message: 'The second answer.' });
    await new Promise((resolve) => setTimeout(resolve, 10));
    assert.deepEqual(signals, ['login asked']);
    answer = json(409, { error: { code: 'X', message: 'The second answer.' } });
    client.loggedInAgain();
    await outcome;
  });

  test(`${name}: another error is shown and the page stays`, async () => {
    answer = json(500, { error: { code: 'SERVER_ERROR', message: 'Something went wrong on our side.' } });
    await assert.rejects(call(), { status: 500, message: 'Something went wrong on our side.' });
    answer = () => Promise.reject(new Error('no network'));
    await assert.rejects(call(), { code: 'OFFLINE', message: /Check your internet/ });
    assert.deepEqual(signals, []);
  });
}

test('a wrong password on the login page is not an ended login', async () => {
  answer = json(401, { error: { code: 'WRONG_LOGIN', message: 'Wrong email or password.' } });
  await assert.rejects(client.api('/api/owner/auth/login', { method: 'POST', body: {} }), { status: 401 });
  assert.deepEqual(signals, []);
});
