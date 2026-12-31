AOS26

# Abacus Online (Markitech): project context for Claude

> This file carries all context and memory so work can continue on any machine.
> (The filename stays `CLAUDE.md` so Claude Code loads it automatically; the AOS26 rule is met by line 1.)

## Collaboration
- User: **Aathi** (intern, Windows 10; mentor persona **Lucy**). Keep explanations clear and focused, explain new jargon/"why", test after changes, and ask before risky actions (deleting files, installing packages, migrations, `git push`). Personal shell details live in `~/.claude/CLAUDE.md`.

## Company rule: AOS26 on every document
- Every new doc is named `AOS26-<name>.md` (e.g. `AOS26-05-flows.md`).
- Line 1 inside every doc is `AOS26`, before the title.
- Links between docs use the prefixed filenames.
- Commit messages start with `AOS26:`. Branch names use it too (`AOS26-<topic>`).
- Why: Aathi's company requires the AOS26 code on all work.
- Enforced: the `commit-msg` hook in `.githooks/` (turned on by `npm install`) and `npm run check:docs` in CI. `CLAUDE.md` and `README.md` are exempt.

## What the product is
An online test system for abacus academies, run as a **multi-academy SaaS** by Markitech.
- **3 apps, one shared backend:** Markitech admin website (React), Academy app (Flutter), Student app (Flutter).
- **Stack (D-49):** Node.js + Express API, React website, PostgreSQL.
- **Source of truth (D-14):** Aathi's Obsidian master plan (`Documents/Obsidian/MT-AB-Master.md` and linked notes, e.g. `MT-AB-competition.md`, `MT-AB-M-CT.md`). It's on Aathi's PC, not in this repo. `AOS26-requirement.md` is the older, smaller first brief.
- **No real user interviews yet (D-16):** Aathi answers as the expert. Every answer is an assumption until step 10 testing.

## Where things are
| Path | What it is |
|------|------------|
| `AOS26-requirement.md` | First brief (outdated, kept for history) |
| `design/AOS26-00-overview.md` | **Start here.** Step status, all decisions (D-n), assumptions (A-n), open questions, "what you learned" |
| `design/AOS26-01-problem.md` … `AOS26-10-test-plan.md` | The 10 product-design steps (problem → test plan) |
| `design/modules/` | One file per feature (M00 to M10), **generated** from the step files |
| `design/tools/build-modules.js` + `modules-config.js` | Generator. Run `node design/tools/build-modules.js design` after editing step files |
| `design/wireframe.pdf` | Wireframe PDF |
| `back/src/{routes,controllers,models,services}` | Express API; tests in `back/src/__tests__/` |
| `front/src/pages/<feature>/` | React website, one folder per feature |
| `back/src/models/payment.model.js` | Every payment is opened and settled here; each purpose registers its `onPaid` settler (plan ones in `plan.model.js`, competition fee in `competitionPayment.model.js`) |
| `back/src/models/academyPlan.model.js` | Plan start, renew, package change and add-ons, once their payment is settled |
| `back/src/models/credits.model.js` | The only code that changes Assessment Credits (D-85) |
| `back/src/models/levelMove.model.js` | The only code that changes a student's Level, and what each kind of move does (D-86) |
| `back/src/services/paymentLink.service.js` | Payment links: `openWithPaymentLink` opens a payment together with its link, so neither is left alone |
| `back/src/services/academyPay.service.js` | An Academy paying online in its app, for a plan purchase or Competition fees: what pressing Pay again does, and what the app opens |
| `back/src/controllers/{plan,payment,limits}.controller.js` | An academy's plan; payments after they are opened; limits changed by hand (`services/limitUndo.js` says if one can be undone) |
| `back/src/services/{question,competition}.rules.js` | Pure rules: levels and question checks; competition slots and times |
| `front/src/lib/useFormSubmit.js`, `useApi.js`, `useListQuery.js` | Shared form submit, loading, and list-page hooks. `useListQuery` hands back a ready `table`; its address rules are in `listAddress.js` |
| `front/src/components/{FormDialog,ActionButton}.jsx` | `FormDialog` and `ConfirmDialog` for everything that saves; `ActionButton` for an action the server allows or refuses. A form on its own page uses `useLeaveGuard.jsx` and `lib/useShowRefusal.js` for what `FormDialog` does by itself |
| `front/src/lib/pageChange.js` | `pageChanged()` after a save that more than one part of a page can show: every load on the page asks again, and no dialog has to know which |
| `front/src/lib/usePurchase.js`, `purchase.js` | The one form behind every plan purchase on the website: Quote, paid now or later, save, and the new Quote when the price changed |
| `front/src/lib/useAddressFilters.js`, `safeNext.js` | A page's filters in the address, for a table with no pages (`useListQuery` is for one with pages); where a login may go afterwards |
| `front/src/components/LoginForm.jsx`, `front/src/pages/PageError.jsx` | The login, on its page or over the page when the session ended, so typed text stays; what shows when a page breaks |
| `scripts/browser-forms.js` | Checks of the website's forms in a real Chrome (`npm run test:browser`). A website bug gets its test here |
| `front/src/pages/payments/components/usePaymentActions.jsx`, `front/src/pages/students/components/useStudentActions.jsx` | Every dialog and message for a payment or a student, for any page that lists them |
| `front/src/pages/students/import/` | The website's Import from Excel (D-90): the rows as one table, and `approveAll.js`, which sends many logins a few in each call |
| `front/src/lib/paid.js` | How something was paid (date, method, proof): the boxes' checks and the body for the API |
| `back/src/services/academy.standing.js` | Academy standing (D-70): what state an academy is in and what it may do now. Every check and the API's `standing` / `actions` come from here |
| `back/src/services/competition.attempt.js` | Competition attempt (D-71): start, answer, submit, auto-submit and a student's result, clock passed in. The deadline rule lives here in JS and SQL side by side |
| `back/src/services/assessment.attempt.js`, `answering.js` | Assessment Attempt, and how an answer is saved in an Assessment or a Competition |
| `assessmentRunning` in `assessment.attempt.js`, `back/src/middlewares/assessmentsUpToDate.js` | Whether an Assessment is running now (status and end time together); each request first closes what is due |
| `back/src/services/competition.lifecycle.js`, `competition.standing.js` | Every status move of a Competition; what may be done with it now, and why not. `competition.register.js` and `competition.messages.js` sit beside them |
| `back/src/services/account.login.js` | One login flow for the owner, academy and student: lock, wrong tries, reset, change password |
| `back/src/services/student.lifecycle.js` | Student lifecycle (D-72): approve and delete, each with the reason the website shows. `canDelete` is the one delete rule |
| `back/src/services/student.input.js`, `student.import.js` | What a student's details must look like, for the forms and the Excel import alike; what an import adds, skips and refuses (D-90) |
| `back/src/services/xlsx.reader.js` | Reads an uploaded `.xlsx` on its own thread with its own memory limit, so a bad file can't stop the API. Any new upload of a file goes this way |
| `back/src/services/student.access.js` | What a Student login may do now (student app #13): Archived, Login paused, and finishing a running test. The login and every student request ask here |
| `back/src/services/transport.js` | Message transport (D-73): one `{ ready, notReady, send }` per channel. Tests use `memoryTransport` with `useTransports`, not fetch fakes |
| `back/src/services/familyMessage.service.js` | Messages to families (D-101). `queueFamilyMessages(client, messages)` saves them in the same transaction as the change and gives `tell`: call it after the commit to send them. `sendFamilyMessages` is for messages without a change |
| `back/src/services/clock.js`, `back/src/utils/atPace.js` | `clock.js`: the minute clocks, one run at a time, shared by whoever asks while it runs. `atPace`: a few sends at once, never all together |
| `back/src/__tests__/{academy,student}-app-examples.json` | A real answer for every route the apps call. Each app keeps a copy (`testing/server_examples.json`) and its GitHub check compares the two, so a changed answer means: write them again (top of `db-academy-app-examples.test.js`), merge here, then copy to the app |
| `back/src/services/receipt.pdf.js`, `receipt.link.js` | The receipt PDF an Academy downloads, and the 10-minute address the app gets it from, with no login (D-91). `front/src/pages/payments/ReceiptPage.jsx` is the owner's printed one: change the two together |
| `back/src/services/plan.quote.js`, `front/src/lib/quote.js` | The Quote (D-76): what a plan purchase costs and gives. The website shows it with `useQuote` and sends the total back; a changed price is refused with `PRICE_CHANGED` |
| `back/src/services/plan.sale.js` | Selling an Add-on by hand, for "Buy add-on" and "Record payment" alike |
| `back/src/services/plan.purchase.js` | The Plan purchase: whether a renewal, Package change now or Add-on may be bought, for the owner website and the Academy app alike. Returns the payment to open; `audience` picks the wording |
| `back/src/services/attempt.result.js` | One Attempt's result (D-83), as SQL: level sat, own paper length, accuracy. Every page that shows a mark uses it |
| `back/src/services/assessment.results.js` | An Assessment's results for the Owner's page (D-92): summary, each Level, rank and accuracy, who hasn't taken it. Built on the Academy app's `resultsByLevel` |
| `back/src/models/insight.model.js` | What could become a problem for the Owner (D-94): quiet academies, renewals kept and lost, academies not entered yet, questions to check |
| `back/src/services/academy.today.js` | What the Academy app points at today (D-95): students to check on, tests that end today, today's exams, the exam day list |
| `back/src/services/family.reminders.js` | The Reminders a family gets by itself (D-95): before an exam, and before an Assessment ends. The minute clocks call it |
| `back/src/models/studentGroup.model.js`, `back/src/services/student.groups.js` | An Academy's student groups and how each one is doing (D-96) |
| `front/src/pages/payments/components/useRevenue.js` | What the revenue chart shows, for the Payments page and the Dashboard |
| `back/src/services/words.js` | The words for every code the API sends in a row (D-74). Pages show `statusWords`, `triggerWords`, `name`; the website keeps only badge colours |
| `back/src/services/messageResult.js` | What happened to a message, with its words (D-87). Every route that sends one answers with it |
| `back/src/utils/{listFilter,listParams,indiaTime}.js` | A list's WHERE; what a list was asked for; India days and hours |
| `back/src/models/questionBank.model.js` | The question bank lock and checks (D-79). Opening registration, a count change, a question delete and a level move all take `questionBank.lock` first, then their own row |
| `front/src/lib/sortRows.js`, `back/src/utils/sort.js` | Sorting (D-80): the website's one sort module, and the server's sort for lists with pages. Empty cells go last both ways on both |
| `front/src/lib/statusChoices.js` | Status filter choices for Students and Competitions (D-80); a test checks them against `words.js` |
| `docs/AOS26-retro-<date>-<topic>.md` | Retros, newest date last: suggested checks and tooling still to add |
| `C:\Users\WIN10\Aathi\mt\AOS26-academy-app\aos_academy_app` | Companion Academy app Flutter repo (`TNlucfer01/AOS26-academy-app`); Academy app UI tickets live there, shared API routes live here |
| `AOS26-dev-setup.md` | Run it locally, real-database tests (`AOS26_DB_TEST=1`), hosting |

**Rule:** never hand-edit `design/modules/*.md`. Edit the step files, then regenerate.

**Building a feature:** its spec is `design/modules/AOS26-Mxx-*.md`. Match screen text to the spec's states table word for word.

**Worktree setup** (from a new git worktree on Windows): `npm run setup:worktree` links `node_modules` from the main repo instead of re-running `npm install`.

**Checks** (run from `AOS26/`; CI runs the same in `.github/workflows/AOS26-checks.yml`): `npm run lint`, `npm run format:check`, `npm run check:docs`, `npm run check:modules`, `npm test`, `npm run test:db`, `npm run test:browser` (builds the website, then opens every owner page in Chrome). `npm test` skips the `db-*.test.js` files and still passes; `npm run test:db` runs them, on an in-memory database unless `DATABASE_URL` is set.

**Coding standards (for code review):** `AOS26-CODING-STANDARDS.md`.

**Migrations go live on merge:** Render runs `npm run db:migrate` on every start, so a migration merged to `main` changes the live Supabase database at once. Ask Aathi before adding one.

## Where the work stands
Release 1 of the Markitech admin website (D-15) is designed and built, including M10 competitions. The Academy app and the Student app are built in their own repos; their API routes live here. Current status, what's waiting on the supervisor, and open questions (OQ-n, A-n): the top of `design/AOS26-00-overview.md`.

## Key decisions to remember (full list in the overview)
- The website has **one user: the Markitech owner** (D-18).
- Academies **self-register and pay online via Razorpay** (D-20); the owner can also record manual payments ([ADR AOS26-0001](docs/adr/AOS26-0001-allow-manual-payments.md), replaces D-31). Duplicate phone/email sign-ups are blocked (D-33).
- **No grace period:** an expired plan goes read-only at once (D-26). Expired is worked out from the plan end date, never stored; ask `academy.standing.js`, don't read `academies.status` (D-70).
- Only academies register students; parents use the child's login (D-12, D-17).
- **No promotion rules:** the academy decides from results (D-6).
- Questions are plain sums with number answers (D-4); the owner types question + answer (D-23, D-37). Bulk questions will be inserted by AI/Lucy (A-12).
- Sent assessments store their own copy of each question, so edits/deletes don't change past results (D-27, D-30).
- Academies can't see questions in an assessment, only level and count (D-46). One assessment can mix levels (D-47).
- Competitions: no plan limits (D-54); academy pays on students' behalf until the exam opens, unpaid registrations are deleted (D-53, D-56, D-58).
- Wireframes are ASCII boxes in markdown, not HTML (D-35).

## Git notes
- Remote: `origin` → `https://github.com/TNlucfer01/AOS26.git` (as of 2026-12-12). Ask Aathi before any push.
- `main` is the PR base. Work on `AOS26-<topic>` branches (e.g. `AOS26-competitions-design`).
- Check a PR's base says `main` before merging it. Stacked PRs merged into their base branch after that base was merged never reach `main`.
- Before starting an umbrella ticket, check `gh pr list` for open sub-issue PRs so wire shapes don't diverge.
- Aathi wants the folder/repo eventually named with AOS26 (e.g. `AOS26-Abacus-online`); check whether that has happened before assuming paths.

- Multi-line commit messages: `git commit -F - <<'EOF'` (quoted `'EOF'`, so apostrophes and `$` stay literal). For big text edits use the Edit tool or a script file, not an inline heredoc.

## Agent skills
The Matt Pocock skills (`mattpocock-skills:*`) are installed and user-invoked: Aathi types `/grill-with-docs`, `/to-spec`, `/to-tickets`, `/implement`, `/retro`.

### Issue tracker
Specs and tickets live in GitHub Issues (`TNlucfer01/AOS26` for backend/website; `TNlucfer01/AOS26-academy-app` for Academy app tickets, whose Seam 1 backend changes live here), managed with the `gh` CLI. See `docs/agents/AOS26-issue-tracker.md`.

### Triage labels
Default five labels: needs-triage, needs-info, ready-for-agent, ready-for-human, wontfix. See `docs/agents/AOS26-triage-labels.md`.

### Domain docs
Single-context: `AOS26-GLOSSARY.md` at the root, ADRs in `docs/adr/`, plus the D-n list in `design/AOS26-00-overview.md`. See `docs/agents/AOS26-domain.md`.
