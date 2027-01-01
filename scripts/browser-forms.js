// AOS26: what the owner website's forms do, tried in a real Chrome by
// test-browser.js: the cursor goes to the first mistake, typed text is not lost
// without a question, and nobody is registered or marked paid by surprise. Also what
// the pages say on their own: the tab's name, where the cursor is, what is loading.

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
    'a page says when it could not read the academies, and tries again': async () => {
      for (const page of ['students', 'payments', 'assessments']) {
        const link = `nav a[href="/${page}"]`;
        await go('/', `!!document.querySelector('${link}')`);
        await run(`window.realFetch = window.fetch;
          window.fetch = (url, ...rest) => String(url).endsWith('/academies/names')
            ? Promise.reject(new TypeError('Failed to fetch')) : realFetch(url, ...rest);
          document.querySelector('${link}').click()`);
        await must(
          `document.body.innerText.includes("Couldn't load the academies.")`,
          `${page} says nothing`,
        );
        await run(`window.fetch = realFetch; button('Try again').click()`);
        await must(
          `!document.body.innerText.includes("Couldn't load the academies.") &&
            [...document.querySelectorAll('select')].some((s) => s.options[0].text === 'All academies' && s.options.length > 1)`,
          `${page}: the academies are not in the list`,
        );
      }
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
    'a half-typed question and My account ask before they are left': async () => {
      const students = `document.querySelector('nav a[href="/students"]').click()`;
      for (const [page, box] of [
        ['/questions/0', `document.querySelector('[aria-label="Number 1"]')`],
        ['/account', `box('Name')`],
      ]) {
        await go(page, `!!${box}`);
        await typeIn(box, '12');
        await run(students);
        await must(`dialog('${QUESTION}')`, `${page} did not ask`);
        await run(`button('Discard').click()`);
        await must(`location.pathname === '/students'`, `${page}: it did not leave`);
      }
    },
    'a question that could not be sent says so on top, not under the answer': async () => {
      await go('/questions/0', `!!box('Answer')`);
      for (const n of [1, 2]) await typeIn(`document.querySelector('[aria-label="Number ${n}"]')`, '2');
      await typeIn(`box('Answer')`, '4');
      await run(`window.realFetch = window.fetch;
        window.fetch = () => Promise.reject(new TypeError('Failed to fetch'));
        button('Save & next').click()`);
      await must(`document.body.innerText.includes("Can't reach the server")`, 'it says nothing');
      await run(`window.fetch = realFetch`);
      await must(`box('Answer').getAttribute('aria-invalid') !== 'true'`, 'the answer is marked wrong');
      await run(`button('Save & next').click()`);
      await must(`box('Answer').value === ''`, 'it was not saved');
      await run(`document.querySelector('nav a[href="/students"]').click()`);
      await must(`location.pathname === '/students'`, 'it asked about a saved question');
    },
    'a filter that leaves nobody does not say that nobody is registered': async () => {
      const payment = `[...document.querySelectorAll('select')]
        .find((s) => s.parentElement.innerText.includes('Payment'))`;
      await go(
        `/competitions/${openCompetition}`,
        `!!document.querySelector('main tbody tr') && !!${payment}`,
      );
      await run(`window.realFetch = window.fetch;
        window.fetch = (url, ...rest) => String(url).includes('/registrations?')
          ? Promise.resolve(new Response('{"registrations":[],"slotCounts":{}}')) : realFetch(url, ...rest);
        choose(${payment}, 'true')`);
      await must(`document.querySelector('main').innerText.includes('No students')`, 'the list is not empty');
      await must(
        `document.querySelector('main').innerText.includes('No students match these filters')`,
        'it says that nobody is registered',
      );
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
      await go('/questions/0', `!!document.querySelector('[aria-label^="Edit question"]')`);
      await run(`[...document.querySelectorAll('[aria-label^="Edit question"]')].at(-1).click()`);
      await must(
        `document.activeElement?.getAttribute('aria-label') === 'Number 1' && !!button('Save changes')`,
        'the cursor is not in the form',
      );
    },
    'Edit and Cancel ask before a half-typed question goes': async () => {
      const first = `document.querySelector('[aria-label="Number 1"]')`;
      const edit = (n) => `document.querySelectorAll('main [aria-label^="Edit question"]')[${n}].click()`;
      await go('/questions/0', `document.querySelectorAll('[aria-label^="Edit question"]').length > 1`);
      await typeIn(first, '4321');
      await run(edit(0));
      await must(`dialog('${QUESTION}')`, 'Edit did not ask');
      await run(`button('Keep editing').click()`);
      await must(`!dialog('${QUESTION}') && ${first}.value === '4321'`, 'the text is gone');
      await run(edit(0));
      await must(`dialog('${QUESTION}')`, 'Edit did not ask again');
      await run(`button('Discard').click()`);
      await must(`!!button('Save changes') && document.activeElement === ${first}`, 'the form did not open');
      await run(`button('Cancel').click()`);
      await must(`!!button('Save & next')`, 'Cancel asked with nothing typed');
      await run(edit(0));
      await must(`!!button('Save changes')`, 'Edit asked with nothing typed');
      await typeIn(first, '9');
      await run(`window.typed = ${first}.value; ${edit(0)}`);
      await must(
        `!dialog('${QUESTION}') && ${first}.value === typed`,
        'Edit on the same question lost the text',
      );
      await run(`button('Cancel').click()`);
      await must(`dialog('${QUESTION}')`, 'Cancel did not ask');
      await run(`button('Discard').click()`);
      await must(`!!button('Save & next') && ${first}.value === ''`, 'Cancel did not go on');
    },
    'the import asks before it is left while logins are going out': async () => {
      await go('/students/import', `!!box('Academy') && box('Academy').options.length > 1`);
      // The server's answers are made up here: one student, whose login never finishes.
      await run(
        `choose(box('Academy'), [...box('Academy').options].find((o) => o.value && !o.disabled).value)`,
      );
      await must(`!button('Choose a file').disabled`, 'no academy was picked');
      await run(`const student = { id: 1, row: 2, name: 'Asha', level: 1 };
        const answers = {
          '/import/check': { ready: [student], toFix: [], skipped: [], refusal: null },
          '/import': { added: [student], toFix: [], skipped: [] },
        };
        window.fetch = (url) => {
          const end = Object.keys(answers).find((e) => url.endsWith(e));
          return end ? Promise.resolve(new Response(JSON.stringify(answers[end]))) : new Promise(() => {});
        };
        const files = new DataTransfer();
        files.items.add(new File(['x'], 'students.xlsx'));
        const input = document.querySelector('input[type="file"]');
        input.files = files.files;
        input.dispatchEvent(new Event('change', { bubbles: true })); true`);
      await must(`!!button('Add 1 and send logins')`, 'the file was not read');
      await run(`button('Add 1 and send logins').click()`);
      await must(`!document.querySelector('input[type="file"]')`, 'the logins did not start');
      const leave = `document.querySelector('nav a[href="/students"]').click()`;
      await run(leave);
      await must(`dialog('Stop sending logins?')`, 'it did not ask');
      await run(`button('Stay here').click()`);
      await must(`!dialog('Stop sending logins?') && location.pathname === '/students/import'`, 'it left');
      await run(leave);
      await must(`dialog('Stop sending logins?')`, 'it did not ask again');
      await run(`button('Stop and leave').click()`);
      await must(`location.pathname === '/students'`, 'it did not leave');
    },
    'an answer with a comma is said to be wrong, not missing': async () => {
      await go('/questions/0', `!!box('Answer')`);
      for (const n of [1, 2]) await typeIn(`document.querySelector('[aria-label="Number ${n}"]')`, '617');
      await typeIn(`box('Answer')`, '1,234');
      await run(`button('Save & next').click()`);
      await must(`document.body.innerText.includes('Use digits only')`, 'it says that there is no answer');
    },
    'an empty list of competitions names the status in words': async () => {
      await go('/competitions', `!!document.querySelector('main select')`);
      const page = `document.querySelector('main').innerText`;
      await run(`choose(document.querySelector('main select'), 'exam_live')`);
      await must(`${page}.includes('No compet')`, 'there is one at Exam live');
      await must(`!${page}.includes('exam_live')`, 'it shows the code');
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
    'another page names itself in the tab and gets the cursor on its title': async () => {
      await go('/', `document.title === 'Dashboard · Abacus Online'`);
      await run(`document.querySelector('nav a[href="/students"]').click()`);
      await must(`document.title === 'Students · Abacus Online'`, 'the tab has another name');
      await must(`document.activeElement?.matches('main h1')`, 'the cursor is not on the title');
      const student = `document.querySelector('main tbody a[href^="/students/"]')`;
      await must(`!!${student}`, 'no students');
      await run(`window.studentName = ${student}.innerText; ${student}.click()`);
      await must(`document.title === studentName + ' · Abacus Online'`, 'the tab does not say which student');
      await run(`document.querySelector('a[href="#page"]').click()`);
      await must(
        `document.activeElement?.tagName === 'MAIN' && location.hash === ''`,
        'Skip to the page does not go there',
      );
    },
    'a table says so while other rows are on their way': async () => {
      const waiting = `[...document.querySelectorAll('main [role="status"]')]
        .some((e) => seen(e) && e.innerText.startsWith('Loading'))`;
      await go('/students', `document.querySelectorAll('main tbody tr a').length > 0 && !${waiting}`);
      await run(`window.realFetch = window.fetch;
        window.held = new Promise((resolve) => (window.letGo = resolve));
        window.fetch = async (url, ...rest) => {
          if (String(url).includes('status=archived')) await held;
          return realFetch(url, ...rest);
        };
        choose([...document.querySelectorAll('select')]
          .find((s) => s.parentElement.innerText.includes('Status')), 'archived')`);
      await must(waiting, 'it says nothing');
      await run(`letGo()`);
      await must(`!${waiting}`, 'it still says Loading');
    },
    'a question is deleted only after a yes, and Undo brings it back': async () => {
      const last = `[...document.querySelectorAll('main [aria-label^="Delete question"]')].at(-1)`;
      await go('/questions/0', `!!${last}`);
      await run(`${last}.click()`);
      await must(`dialog('Delete this question?')`, 'it did not ask');
      await run(`button('Cancel').click()`);
      await must(`!document.querySelector('dialog[open]')`, 'the question stayed open');
      await must(`!document.body.innerText.includes('Question deleted.')`, 'it was deleted after Cancel');
      await run(`${last}.click()`);
      await must(`dialog('Delete this question?')`, 'it did not ask again');
      await run(`button('Delete').click()`);
      await must(`document.body.innerText.includes('Question deleted.') && !!button('Undo')`, 'no Undo');
      await run(`button('Undo').click()`);
      await must(`!document.body.innerText.includes('Question deleted.')`, 'Undo did nothing');
      await must(`!document.querySelector('main [role="alert"]')`, 'it did not come back');
    },
    'Open registration on a new competition asks first': async () => {
      await go('/competitions/new', `!!button('Open registration')`);
      await run(`button('Open registration').click()`);
      await must(`document.activeElement === box('Name')`, 'it asked before the mistakes were shown');
      await typeIn(`box('Name')`, 'Spring cup');
      await run(`button('Open registration').click()`);
      await must(`dialog('Open registration · Spring cup')`, 'it did not ask');
      await run(`button('Cancel').click()`);
      await must(
        `!document.querySelector('dialog[open]') && location.pathname === '/competitions/new'`,
        'it went on after Cancel',
      );
    },
    'a competition opens from its name, and says when its list was loaded': async () => {
      const link = `document.querySelector('main tbody a[href="/competitions/${openCompetition}"]')`;
      await go('/competitions', `!!${link}`);
      await run(`${link}.click()`);
      await must(
        `/Updated \\d{1,2}:\\d{2}/.test(document.querySelector('main').innerText)`,
        'it does not say when',
      );
    },
    'the arrow keys read the revenue chart': async () => {
      const chart = `document.querySelector('[role="group"][aria-label*="received from"]')`;
      const press = (key) =>
        `${chart}.dispatchEvent(new KeyboardEvent('keydown', { key: '${key}', bubbles: true }))`;
      await go('/', `!!${chart}`);
      await run(`${chart}.focus(); ${press('End')}`);
      await must(`/\\d payment/.test(${chart}.innerText)`, 'the last bar says nothing');
      await run(press('Escape'));
      await must(`!/\\d payment/.test(${chart}.innerText)`, 'Esc does not close it');
    },
    'the card of academies not renewed opens the expired ones': async () => {
      await go('/', `[...document.querySelectorAll('main a')].some((a) => /not renewed/i.test(a.innerText))`);
      await run(
        `[...document.querySelectorAll('main a')].find((a) => /not renewed/i.test(a.innerText)).click()`,
      );
      await must(
        `location.pathname === '/academies' && location.search === '?status=expired'`,
        'it opens them all',
      );
    },
    'a full academy is not said to have expired': async () => {
      const link = `document.querySelector('main a[href="/academies/${academy}"]')`;
      for (const planEnded of [false, true]) {
        await go('/academies', `!!${link}`);
        await run(`window.realFetch = window.fetch;
          window.fetch = async (url, ...rest) => {
            const answer = await realFetch(url, ...rest);
            if (!String(url).endsWith('/academies/${academy}')) return answer;
            const body = await answer.json();
            body.academy.planEnded = ${planEnded};
            body.academy.actions.addStudent = { ok: false, reason: 'All student places are used.' };
            return new Response(JSON.stringify(body));
          };
          ${link}.click()`);
        await must(`!!button('Archive')`, 'the academy did not open');
        await must(
          `document.querySelector('main').innerText.includes('read-only') === ${planEnded}`,
          `plan ended: ${planEnded}, but the page says something else`,
        );
      }
    },
    'the Search box stays when a search that found nothing is cleared': async () => {
      const rows = `document.querySelectorAll('main tbody tr a').length`;
      await go('/students', `${rows} > 0`);
      await run(`window.search = document.querySelector('main input[type="search"]'); true`);
      await typeIn(`search`, 'nobody-has-this-name');
      await must(`${rows} === 0`, 'the search found someone');
      await run(`Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(search, '');
        search.dispatchEvent(new Event('input', { bubbles: true }))`);
      await must(`${rows} > 0`, 'the students did not come back');
      await must(`search.isConnected && document.activeElement === search`, 'the box went away while typing');
    },
    'a page that breaks says so in our words and keeps the menu': async () => {
      await go('/', `!!document.querySelector('nav a[href="/packages"]')`);
      // An answer the page can't draw. What React says about it is expected, so it isn't a problem here.
      await run(`window.console.error = () => {};
        window.realFetch = window.fetch;
        window.fetch = (url, ...rest) => String(url).endsWith('/packages')
          ? Promise.resolve(new Response('{"packages":7,"addons":7}')) : realFetch(url, ...rest);
        document.querySelector('nav a[href="/packages"]').click()`);
      await must(
        `document.body.innerText.includes('Something went wrong on this page') && !!button('Try again')`,
        'it does not say so',
      );
      await run(`window.fetch = realFetch; document.querySelector('nav a[href="/students"]').click()`);
      await must(`!!document.querySelector('main h1')`, 'the menu is gone');
      await go('/packages', `!!document.querySelector('main h1')`);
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
    'a new password stays on the screen when the page behind it cannot load again': async () => {
      await go(`/academies/${academy}`, `!!button('Send login')`);
      await run(`button('Send login').click()`);
      await must(`!!button('Make new password')`, 'the dialog did not open');
      await run(`window.realFetch = window.fetch;
        window.fetch = (url, options) => (options?.method ?? 'GET') === 'GET'
          ? Promise.reject(new TypeError('Failed to fetch')) : realFetch(url, options);
        button('Make new password').click()`);
      await must(`document.body.innerText.includes("Couldn't load the academy.")`, 'it does not say so');
      await must(`!!button('Done') && !!document.querySelector('main h1')`, 'the new password is gone');
      await run(`window.fetch = realFetch; button('Done').click()`);
      await must(`!document.querySelector('dialog[open]') && !!button('Try again')`, 'no Try again');
      await run(`button('Try again').click()`);
      await must(`!document.body.innerText.includes("Couldn't load the academy.")`, 'it did not load again');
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
