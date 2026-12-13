AOS26

# Coding Standards

Judgement-call rules for code review (`/code-review`). Mechanical rules (syntax, unused variables, doc naming, formatting, module generation) live in `npm run lint`, `npm run format:check`, `npm run check:docs`, and `npm run check:modules`.

## Validation and forms

- **Share field validators across entities**: Keep validation rules (`mobileNumber`, email/field checks) in the shared frontend and backend validation modules rather than duplicating regexes or rules inside individual dialogs or controllers. When a rule changes for one entity form, check sibling entity forms (`Student`, `Academy`, `Owner`).

## Domain state and limits

- **Use glossary terms consistently**: UI copy, API errors, models, and tests must use the canonical terms in `AOS26-GLOSSARY.md` rather than avoided synonyms.
- **Seat-holding status transitions**: Transitions between statuses that already hold an Academy student seat (such as `waiting_approval` to `active`) must not re-run `assertSeat`; otherwise an Academy at 100% capacity cannot approve waiting students.
- **Payment uniformity (ADR `AOS26-0001`)**: All payment revenue, settlement, and visibility logic must flow through `payment.model.js` (`onPaid` settlers) and support both `razorpay` and `manual` payment methods unless a feature explicitly distinguishes them.

## Testing boundaries

- **Test at the highest existing seam**: Prefer `supertest` against `createApp()` for backend API/DB checks and `node --test` pure-model helpers for frontend logic.
- **No ad-hoc test hooks in production modules**: Keep test-only database setup in dedicated test helpers or `db-*.test.js` harnesses rather than adding test-only mutators to production runtime modules.
