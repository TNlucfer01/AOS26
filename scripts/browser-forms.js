// AOS26: what the owner website's forms do, tried in a real Chrome by
// test-browser.js: the cursor goes to the first mistake, typed text is not lost
// without a question, and nobody is registered or marked paid by surprise.

// Runs in the page: small helpers to find what the owner sees, in the dialog on top if one is open.
const HELPERS = `
  window.seen = (el) => el.getClientRects().length > 0;
  window.front = () => [...document.querySelectorAll('dialog[open]')].at(-1) ?? document;
  window.button = (words) => [...front().querySelectorAll('button')]
    .filter(seen).find((b) => b.innerText.trim().startsWith(words));
  window.box = (words) => [...front().querySelectorAll('label')]
    .filter((l) => seen(l) && l.innerText.trim() === words).map((l) => l.control)[0];
  window.dialog = (title) => [...document.querySelectorAll('dialog[open] h2')]
    .some((h) => h.innerText === title);
  window.choose = (select, value) => {
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(select, value);
    select.dispatchEvent(new Event('change', { bubbles: true }));
  };
  true`;
const QUESTION = 'Discard what you typed?';

/** @returns {Promise<number>} how many checks failed */
export async function checkForms({
  openPage,
  run,
  waitFor,
  type,
  pressEsc,
  pressTab,
  openCompetition,
  academy,
}) {
  const must = async (expression, words) => {
    if (!(await waitFor(expression))) throw new Error(words);
  };
  /** Opens a page and waits until `ready` is there. */
  const go = async (page, ready) => {
    await openPage(page);
    await must(`location.pathname === ${JSON.stringify(page)} && document.readyState === 'complete'`, page);
    await run(HELPERS);
    await must(ready, `${page} did not open`);
  };
  const typeIn = async (box, text) => {
    await run(`${box}.focus()`);
    await type(text);
  };

  const checks = {
    'a refused form puts the cursor in the first box with a mistake': async () => {
      await go('/competitions/new', `!!button('Save draft')`);
      await run(`button('Save draft').click()`);
      await must(`document.activeElement === box('Name')`, 'the cursor is not in Name');
      await must(`box('Name').getAttribute('aria-invalid') === 'true'`, 'Name shows no mistake');
    },
    'a page with something typed asks before it is left': async () => {
      await go('/competitions/new', `!!box('Name')`);
      await typeIn(`box('Name')`, 'Spring cup');
      await run(`document.querySelector('nav a[href="/students"]').click()`);
      await must(`dialog('${QUESTION}')`, 'it did not ask');
      await run(`button('Keep editing').click()`);
      await must(`!dialog('${QUESTION}') && box('Name').value === 'Spring cup'`, 'the text is gone');
      await run(`document.querySelector('nav a[href="/students"]').click()`);
      await must(`dialog('${QUESTION}')`, 'it did not ask again');
      await run(`button('Discard').click()`);
      await must(`location.pathname === '/students'`, 'it did not leave');
    },
    'a dialog asks only when something was typed': async () => {
      await go('/academies/new', `dialog('Add academy') && !!box('Academy name')`);
      await typeIn(`box('Academy name')`, 'Bright Abacus');
      await pressEsc();
      await must(`dialog('${QUESTION}')`, 'Esc did not ask');
      await run(`button('Keep editing').click()`);
      await must(
        `!dialog('${QUESTION}') && box('Academy name').value === 'Bright Abacus'`,
        'the text is gone',
      );
      await run(`button('Cancel').click()`);
      await must(`dialog('${QUESTION}')`, 'Cancel did not ask');
      await run(`button('Discard').click()`);
      await must(`!document.querySelector('dialog[open]')`, 'Discard did not close it');
      await run(`button('Add academy').click()`);
      await must(`dialog('Add academy') && !!box('Academy name')`, 'it did not open again');
      await run(`button('Cancel').click()`);
      await must(`!document.querySelector('dialog[open]')`, 'it asked with nothing typed');
    },
    'Cancel pressed straight after Keep editing asks again': async () => {
      await go('/academies/new', `dialog('Add academy') && !!box('Academy name')`);
      await typeIn(`box('Academy name')`, 'Bright Abacus');
      await run(`button('Cancel').click()`);
      await must(`dialog('${QUESTION}')`, 'Cancel did not ask');
      // The browser says a dialog closed a moment later. Cancel is pressed before
      // that, and we look only once it has been said.
      await run(`window.closeSaid = false;
        front().addEventListener('close', () => setTimeout(() => (window.closeSaid = true), 200), { once: true });
        button('Keep editing').click();
        Promise.resolve().then(() => button('Cancel').click()); true`);
      await must(`window.closeSaid`, 'the question never closed');
      await must(`dialog('${QUESTION}')`, 'the question went away by itself');
    },
    'Save & next keeps the number of boxes and starts at the first': async () => {
      const number = (n) => `document.querySelector('[aria-label="Number ${n}"]')`;
      await go('/questions/0', `!!button('Add number')`);
      await run(`button('Add number').click()`);
      await must(`!!${number(3)}`, 'no third box');
      for (const n of [1, 2, 3]) await typeIn(number(n), String(n));
      await typeIn(`box('Answer')`, '6');
      await run(`button('Save & next').click()`);
      await must(`!!${number(1)} && ${number(1)}.value === '' && !!${number(3)}`, 'the boxes went back to 2');
      await must(`document.activeElement === ${number(1)}`, 'the cursor is not in the first number');
    },
    'Edit in the list goes up to the form': async () => {
      await go('/questions/0', `!!document.querySelector('[aria-label="Edit question"]')`);
      await run(`[...document.querySelectorAll('[aria-label="Edit question"]')].at(-1).click()`);
      await must(
        `document.activeElement?.getAttribute('aria-label') === 'Number 1' && !!button('Save changes')`,
        'the cursor is not in the form',
      );
    },
    'nobody is picked for the owner when registering a student': async () => {
      await go(`/competitions/${openCompetition}`, `!!button('Register student')`);
      await run(`button('Register student').click()`);
      await must(`dialog('Register student') && !!box('Student')`, 'the dialog did not open');
      await must(`box('Academy').value === '' && box('Student').value === ''`, 'someone is picked already');
      await must(`[...document.querySelectorAll('dialog[open] button')].at(-1).disabled`, 'Register is on');
    },
    'students hidden by a filter are not marked paid': async () => {
      await go(
        `/competitions/${openCompetition}`,
        `!!document.querySelector('input[aria-label^="Select "]')`,
      );
      await run(`window.first = document.querySelector('input[aria-label^="Select "]');
        window.student = first.getAttribute('aria-label').slice(7); first.click()`);
      await must(`!!button('Mark paid (1)')`, 'nothing was ticked');
      await run(`button('Mark paid (1)').click()`);
      await must(
        `document.querySelector('dialog[open]')?.innerText.includes(student)`,
        'the name is not shown',
      );
      await run(`button('Cancel').click()`);
      await must(`!document.querySelector('dialog[open]')`, 'the dialog did not close');
      await run(`choose([...document.querySelectorAll('select')]
        .find((s) => s.parentElement.innerText.includes('Payment')), 'true')`);
      await must(`!button('Mark paid')`, 'a hidden student is still counted');
    },
    'every list keeps its filters in the address': async () => {
      const list = (words) => `[...document.querySelectorAll('select')]
        .find((s) => s.parentElement.innerText.includes('${words}'))`;
      for (const [page, words, value, address] of [
        ['/academies', 'Status', 'expired', '?status=expired'],
        [`/competitions/${openCompetition}`, 'Payment', 'false', '?paid=false'],
        [`/academies/${academy}`, 'Reason', 'top_up', '?reason=top_up'],
      ]) {
        await go(page, `!!${list(words)}`);
        await run(`choose(${list(words)}, '${value}')`);
        await must(`location.search === '${address}'`, `${page} keeps ${words} for itself`);
        await run(`window.old = true; location.reload()`);
        await must(`!window.old && ${list(words)}?.value === '${value}'`, `${page} forgot it`);
      }
    },
    'the card of academies not renewed opens the expired ones': async () => {
      await go(
        '/',
        `[...document.querySelectorAll('main a')].some((a) => a.innerText.includes('Not renewed'))`,
      );
      await run(
        `[...document.querySelectorAll('main a')].find((a) => a.innerText.includes('Not renewed')).click()`,
      );
      await must(
        `location.pathname === '/academies' && location.search === '?status=expired'`,
        'it opens them all',
      );
    },
    'the focus ring shows on a card that has its own shadow': async () => {
      await go('/', `!!document.querySelector('main a.shadow-card')`);
      await pressTab(); // the ring is for the keyboard, so use it first
      await run(`document.querySelector('main a.shadow-card').focus()`);
      await must(
        `getComputedStyle(document.activeElement).outlineStyle === 'solid' &&
          document.activeElement.matches('main a.shadow-card')`,
        'no ring',
      );
    },
    'a new login shows at once in the list of emails behind it': async () => {
      const rows = `document.querySelectorAll('main tbody tr').length`;
      await go(`/academies/${academy}`, `!!button('Send login')`);
      await run(`[...document.querySelectorAll('[role="tab"]')]
        .find((t) => t.innerText.startsWith('Emails')).click()`);
      await must(`!!button('Send message') && !!document.querySelector('main table')`, 'no list of emails');
      await run(`window.rowsBefore = ${rows}; button('Send login').click()`);
      await must(`!!button('Make new password')`, 'the dialog did not open');
      await run(`button('Make new password').click()`);
      await must(`!!button('Done')`, 'no new login');
      await run(`button('Done').click()`);
      await must(`${rows} > rowsBefore`, 'the login is not in the list');
    },
    'a payment marked paid on the Dashboard is counted in every card': async () => {
      const asked = `performance.getEntriesByType('resource').filter((r) => r.name.endsWith('/dashboard/insights')).length`;
      await go('/', `!!button('Mark as paid') && ${asked} > 0`);
      await run(`window.askedBefore = ${asked}; button('Mark as paid').click()`);
      await must(`dialog('Mark as paid') && !!box('Paid by')`, 'the dialog did not open');
      await run(`choose(box('Paid by'), 'cash')`);
      await run(`button('Mark as paid').click()`);
      await must(`!document.querySelector('dialog[open]')`, 'it was not marked paid');
      await must(`${asked} > askedBefore`, 'the Renewals cards were not asked again');
    },
  };

  let failed = 0;
  for (const [name, check] of Object.entries(checks)) {
    try {
      await check();
      console.log(`ok   ${name}`);
    } catch (err) {
      failed += 1;
      console.log(`FAIL ${name}\n       ${err.message}`);
    }
  }
  return failed;
}
