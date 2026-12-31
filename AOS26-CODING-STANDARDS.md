AOS26

# Coding Standards

Judgement-call rules for code review (`/code-review`). Mechanical rules (syntax, unused variables, doc naming, formatting, module generation) live in `npm run lint`, `npm run format:check`, `npm run check:docs`, and `npm run check:modules`.

## Validation and forms

- **Share field validators across entities**: Keep validation rules (`mobileNumber`, email/field checks) in the shared frontend and backend validation modules rather than duplicating regexes or rules inside individual dialogs or controllers. When a rule changes for one entity form, check sibling entity forms (`Student`, `Academy`, `Owner`).

## Domain state and limits

- **Use glossary terms consistently**: UI copy, API errors, models, and tests must use the canonical terms in `AOS26-GLOSSARY.md` rather than avoided synonyms.
- **One rule, two audiences**: When the Owner and the Academy can do the same action, one module in `services/` or `models/` decides whether it is allowed, and both controllers call it. Only the wording differs, picked by `audience` (see `assertCan` in `academy.standing.js`) or passed in by the caller (see `pickStudents` in `student.model.js`).
- **The website asks before it offers**: What may be done now comes from the server as `actions`, with the reason when it may not (`academy.standing.js`, `competition.standing.js`). A page shows it with `ActionButton` and never works the rule out itself.
- **Seat-holding status transitions**: Transitions between statuses that already hold an Academy student seat (such as `waiting_approval` to `active`) must not re-run `assertSeat`; otherwise an Academy at 100% capacity cannot approve waiting students.
- **Lock what a check depends on (D-79)**: When a rule reads one table to allow a change to another (enough questions in the bank to open a competition), every change that could break the rule takes the same lock, in the same order (for the question bank, `questionBank.lock` first, then the row). A count checked outside that lock can be wrong a moment later.
- **Check again in the write after a slow step**: When a rule is read, then something slow runs (a password check, a payment call), the `UPDATE` that follows repeats the rule in its `WHERE`, and no row updated means refused. See `recordLogin` in `studentLogin.model.js`.
- **Count a grace period from the test's deadline**: `attempts.submitted_at` is when the student pressed Hand in, which can be many minutes before it reached the server. Anything that stays open "for a while after" uses `ATTEMPT_DEADLINE_SQL` with `LATE_ANSWERS_SQL` (student app #13).
- **Mark out of what the student got (D-79)**: A score is out of the questions on that student's own paper or attempt, never a setting that could differ from it.
- **A percent comes from the server (D-99)**: `utils/percent.js` rounds it down to one decimal, and everything that shows it shows that number. Don't divide or round it again on the website or in an app.
- **Payment uniformity (ADR `AOS26-0001`)**: All payment revenue, settlement, and visibility logic must flow through `payment.model.js` (`onPaid` settlers) and support both `razorpay` and `manual` payment methods unless a feature explicitly distinguishes them.

## Testing boundaries

- **Test at the highest existing seam**: Prefer `supertest` against `createApp()` for backend API/DB checks and `node --test` pure-model helpers for frontend logic.
- **Test the code that really runs (D-80)**: Test the function the screen or route actually calls. When a helper ends up used only by its tests, delete it rather than keep testing it.
- **Test tokens look like real ones**: A token made with `signToken` in a test carries the same fields as the one the login route makes, so a new check on it can't break the test.
- **See a bug's test fail first**: Run the new test on the code as it was, and keep the reason it failed. A test that passes there is testing something else.
- **No real clock in a test**: Pass the time in, or work it out from now, so a test passes at any hour. The competition tests used to fail every day after 12:30 India time.
- **No ad-hoc test hooks in production modules**: Keep test-only database setup in dedicated test helpers or `db-*.test.js` harnesses rather than adding test-only mutators to production runtime modules.
- **Start a database test from the test world**: `back/src/__tests__/helpers/world.js` makes an Owner, an Academy, students and a Competition with rows that pass every rule, and calls the API signed in as each of them. Move an older test onto it when you touch its setup.
