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
export async function checkForms({ openPage, run, waitFor, type, pressEsc, pressTab, openCompetition }) {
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
    'a login that ends while typing is asked over the page, and the save goes on': async () => {
      await go('/account', `!!box('Name')`);
      await typeIn(`box('Name')`, 'Asha');
      // The login "ends" here only: until it is given again, a save is refused.
      await run(`window.realFetch = window.fetch;
        window.typed = box('Name').value;
        window.loggedIn = false;
        window.answer = (status, body) => new Response(JSON.stringify(body), { status });
        window.fetch = async (url, options = {}) => {
          const at = new URL(url, location.href).pathname;
          if (at.endsWith('/auth/login')) {
            loggedIn = true;
            return answer(200, await (await realFetch('/api/owner/auth/me')).json());
          }
          if (at === '/api/owner/account' && !loggedIn)
            return answer(401, { error: { code: 'NOT_LOGGED_IN', message: 'Please log in.' } });
          return realFetch(url, options);
        };
        button('Save changes').click()`);
      await must(`dialog('Log in again')`, 'it did not ask over the page');
      await must(`document.querySelector('main form input').value === typed`, 'what was typed is gone');
      await typeIn(`front().querySelector('input[type="email"]')`, 'owner@example.com');
      await typeIn(`front().querySelector('input[type="password"]')`, 'anything');
      await run(`button('Log in').click()`);
      await must(`!document.querySelector('dialog[open]')`, 'the login stayed');
      await must(`document.body.innerText.includes('Your details are saved.')`, 'the save did not go on');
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
