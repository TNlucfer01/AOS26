// AOS26: opens every owner page once in a real Chrome and fails if one is broken:
// a script error, a failed API call, "Couldn't load", "Page not found", or a page that never finishes.
// Then it tries the forms' own behaviour (browser-forms.js).
//
//   npm run test:browser     (needs Google Chrome; set CHROME_PATH if it isn't found)
//
// It talks to Chrome through its DevTools protocol, so no extra package is needed.
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { navItems } from '../front/src/components/navItems.js';
import { checkForms } from './browser-forms.js';
import { startDemoSite } from './demo-site.js';

const EMAIL = 'owner@example.com';
const PASSWORD = 'BrowserTest123!';
const PAGE_TIMEOUT = 15_000;

const chromePath = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  '/usr/bin/google-chrome',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
].find((p) => p && existsSync(p));
if (!chromePath) throw new Error('Google Chrome was not found. Set CHROME_PATH to it.');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Starts Chrome with an empty profile and connects to one blank tab. */
async function openChrome(profile) {
  const chrome = spawn(
    chromePath,
    [
      '--headless=new',
      '--remote-debugging-port=0',
      `--user-data-dir=${profile}`,
      '--no-first-run',
      'about:blank',
    ],
    { stdio: ['ignore', 'ignore', 'pipe'] },
  );
  const browserUrl = await new Promise((resolve, reject) => {
    let text = '';
    chrome.on('error', reject);
    chrome.on('exit', () => reject(new Error(`Chrome stopped early.\n${text}`)));
    chrome.stderr.on('data', (chunk) => {
      text += chunk;
      const found = text.match(/DevTools listening on (ws:\S+)/);
      if (found) resolve(found[1]);
    });
  });
  const tabs = await (await fetch(`http://${new URL(browserUrl).host}/json/list`)).json();
  const socket = new WebSocket(tabs.find((t) => t.type === 'page').webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.onopen = resolve;
    socket.onerror = () => reject(new Error('Could not connect to Chrome.'));
  });

  let lastId = 0;
  const waiting = new Map();
  const listeners = [];
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(data);
    if (!message.id) return listeners.forEach((listen) => listen(message));
    const { resolve, reject } = waiting.get(message.id);
    waiting.delete(message.id);
    if (message.error) reject(new Error(message.error.message));
    else resolve(message.result);
  };
  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      waiting.set(++lastId, { resolve, reject });
      socket.send(JSON.stringify({ id: lastId, method, params }));
    });
  return { chrome, send, onEvent: (listen) => listeners.push(listen) };
}

async function main() {
  const { url, query } = await startDemoSite({ email: EMAIL, password: PASSWORD });
  const id = async (sql) => (await query(sql)).rows[0].id;
  const attempt = (await query(`SELECT id, academy_id FROM assessments ORDER BY id LIMIT 1`)).rows[0];
  const answered = (
    await query(
      `SELECT at.id, at.assessment_id, at.academy_id FROM attempts at JOIN answers a ON a.attempt_id = at.id
        WHERE at.status = 'submitted' ORDER BY at.id LIMIT 1`,
    )
  ).rows[0];
  const academy = await id(`SELECT id FROM academies ORDER BY id LIMIT 1`);
  const draft = await id(`SELECT id FROM competitions WHERE status = 'draft' LIMIT 1`);
  const released = await id(`SELECT id FROM competitions WHERE status = 'results_released' LIMIT 1`);
  const openComp = await id(
    `SELECT competition_id AS id FROM registrations r JOIN competitions c ON c.id = r.competition_id
      WHERE c.status = 'registration_open' AND NOT r.paid GROUP BY 1 ORDER BY count(*) DESC LIMIT 1`,
  );
  const pages = [
    ...navItems.map((item) => item.path),
    '/account',
    '/academies/new',
    `/academies/${academy}`,
    `/academies/${academy}/edit`,
    `/academies/${attempt.academy_id}/assessments/${attempt.id}`,
    `/academies/${answered.academy_id}/assessments/${answered.assessment_id}/attempts/${answered.id}`,
    '/questions/0',
    `/students/import?academyId=${academy}`,
    `/students/${await id(`SELECT id FROM students ORDER BY id LIMIT 1`)}`,
    `/payments/${await id(`SELECT id FROM payments WHERE status = 'paid' ORDER BY id LIMIT 1`)}/receipt`,
    '/competitions/new',
    `/competitions/${draft}`,
    `/competitions/${draft}/edit`,
    `/competitions/${released}`,
    `/competitions/${released}/certificates`,
    '/components',
  ];

  const profile = mkdtempSync(path.join(tmpdir(), 'aos26-chrome-'));
  let browser;
  try {
    browser = await openChrome(profile);
    const { send, onEvent } = browser;
    const run = async (expression) => {
      const { result, exceptionDetails } = await send('Runtime.evaluate', {
        expression,
        returnByValue: true,
      });
      if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
      return result.value;
    };
    const waitFor = async (expression) => {
      const end = Date.now() + PAGE_TIMEOUT;
      while (Date.now() < end) {
        if (await run(expression)) return true;
        await sleep(100);
      }
      return false;
    };

    let problems = [];
    const open = new Map(); // requests still running: id -> { loaderId, url }
    onEvent(({ method, params }) => {
      if (method === 'Runtime.exceptionThrown')
        problems.push(params.exceptionDetails.exception?.description ?? params.exceptionDetails.text);
      if (method === 'Runtime.consoleAPICalled' && params.type === 'error')
        problems.push(`console.error: ${params.args.map((a) => a.value ?? a.description).join(' ')}`);
      if (method === 'Network.requestWillBeSent')
        open.set(params.requestId, { loaderId: params.loaderId, url: params.request.url });
      if (method === 'Network.loadingFinished' || method === 'Network.loadingFailed')
        open.delete(params.requestId);
      if (method === 'Network.responseReceived' && params.response.status >= 400)
        problems.push(`${params.response.status} from ${new URL(params.response.url).pathname}`);
      // "Leave this page?" would stop everything here: leave.
      if (method === 'Page.javascriptDialogOpening') send('Page.handleJavaScriptDialog', { accept: true });
    });
    for (const part of ['Page', 'Runtime', 'Network']) await send(`${part}.enable`);

    // Log in the way the owner does: type both boxes and press Enter.
    await send('Page.navigate', { url: `${url}/login` });
    if (!(await waitFor(`!!document.querySelector('input[type=password]')`)))
      throw new Error('The login page did not open.');
    for (const [box, text] of [
      ['email', EMAIL],
      ['password', PASSWORD],
    ]) {
      await run(`document.querySelector('input[type=${box}]').focus()`);
      await send('Input.insertText', { text });
    }
    const press = async (key) => {
      await send('Input.dispatchKeyEvent', { type: 'keyDown', ...key });
      await send('Input.dispatchKeyEvent', { type: 'keyUp', ...key });
    };
    await press({ key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' });
    if (!(await waitFor(`location.pathname === '/' && !!document.querySelector('main h1')`)))
      throw new Error(`Login failed: ${await run('document.body.innerText')}`);
    console.log('ok   login');

    let failed = 0;
    for (const page of pages) {
      problems = [];
      open.clear();
      const { loaderId } = await send('Page.navigate', { url: url + page });
      // Only this page's own requests: Chrome may never say how the last page's ended.
      const running = () => [...open.values()].filter((r) => r.loaderId === loaderId).map((r) => r.url);
      const loading = `[...document.querySelectorAll('[role=status]')]
        .filter((e) => e.getClientRects().length > 0) // a closed dialog is on the page but not shown
        .map((e) => e.innerText)
        .filter((words) => words.startsWith('Loading')).join(', ')`;
      const ready = `document.readyState === 'complete' && !!document.querySelector('h1') && !(${loading})`;
      // Two looks in a row: a page that has just loaded may start one more request.
      let done = false;
      const end = Date.now() + PAGE_TIMEOUT;
      while (!done && Date.now() < end) {
        const looksReady = async () => running().length === 0 && (await run(ready));
        done = (await looksReady()) && (await sleep(200), await looksReady());
        if (!done) await sleep(50);
      }
      const text = await run('document.body.innerText');
      if (!done)
        problems.push(
          `did not finish loading: ${running().join(', ') || (await run(loading)) || 'no title'}`,
        );
      if (text.includes("Couldn't load")) problems.push(`shows "Couldn't load"`);
      if (text.includes('Page not found')) problems.push('shows "Page not found"');
      const at = await run('location.pathname');
      if (at !== page.split('?')[0]) problems.push(`went to ${at}`);
      console.log(`${problems.length ? 'FAIL' : 'ok  '} ${page}`);
      problems.forEach((p) => console.log(`       ${p}`));
      if (problems.length) failed += 1;
    }
    console.log(`${pages.length - failed} of ${pages.length} pages work.`);

    problems = [];
    const wrong = await checkForms({
      openPage: (page) => send('Page.navigate', { url: url + page }),
      run,
      waitFor,
      type: (text) => send('Input.insertText', { text }),
      pressEsc: () => press({ key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 }),
      pressTab: () => press({ key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 }),
      openCompetition: openComp,
      academy: attempt.academy_id,
    });
    problems.forEach((p) => console.log(`       ${p}`));
    return failed || wrong || problems.length ? 1 : 0;
  } finally {
    if (browser) {
      const closed = new Promise((resolve) => browser.chrome.once('exit', resolve));
      browser.send('Browser.close').catch(() => {});
      await closed;
    }
    rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
}

main().then(
  (code) => process.exit(code),
  (err) => {
    console.error(err);
    process.exit(1);
  },
);
