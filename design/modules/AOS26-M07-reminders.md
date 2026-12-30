AOS26

# M07 · Reminders and notifications

> **Generated** from the step files on 2026-12-11. Hand-written parts: Purpose, API, Depends on, Notes.

## Purpose

Send limit alerts, renewal reminders, expiry notices and logins by WhatsApp, email and Phone alert, automatically or with the owner's one-click button.

**Used by:** System (background job) and the owner (Dashboard Remind button)

## User stories

| ID | User story | Persona | Priority | Why this priority |
|----|------------|---------|----------|-------------------|
| US-11 | As the owner, I want the system to remind academies automatically (80%, 100%, expiry, grace period) by email + WhatsApp so that I never chase them by hand. | P-1 | Must | Core of the problem statement |

## Acceptance criteria

#### US-11 Reminders
- Alerts at 80% and 100% of any limit, and renewal reminders before the plan ends (e.g. 7, 3 and 1 day before *(agreed, D-34)*). On the expiry date the account becomes **read-only at once**: no grace period (D-26). Data is never deleted.
- Each reminder is sent once per trigger (no duplicate messages).

## Flows

### FL-09 · Automatic reminders (system, US-11, D-26)

Runs once a day, plus whenever usage changes.

```mermaid
flowchart TD
  A[Daily check + on every new student or assessment] --> B{Usage hits 80% of a limit?}
  B -- Yes, not sent before --> B1[Send 80% alert: email + WhatsApp + Phone alert]
  A --> C{Usage hits 100%?}
  C -- Yes, not sent before --> C1[Send 100% alert. Block only new adds. Suggest upgrade or add-on]
  A --> D{Plan ends in 7, 3 or 1 days?}
  D -- Yes --> D1[Send renewal reminder]
  A --> E{Plan end date passed?}
  E -- Yes --> E1[Account becomes read-only at once. No grace period. Send expired message]
  B1 --> L[Log in academy History]
  C1 --> L
  D1 --> L
  E1 --> L
```

| Case | What happens |
|------|--------------|
| Same trigger again | Not sent twice (one message per trigger per period) |
| Monthly assessment limit resets | 80%/100% alerts can fire again next month |
| Academy renews | Read-only ends at once; data was never deleted |
| Message fails | Retry *(agreed, D-34: 3 tries)*, then mark "failed" in History so the owner sees it |

## Data

| Entity | Key fields | Created by | Owned by | Lifecycle |
|--------|-----------|-----------|----------|-----------|
| **Notification log** | academy, trigger (80%, 100%, 7/3/1 days, expired, Remind, Competition news), channel, status, tries, date | System / Owner | Markitech | sending → sent / failed (after 3 tries) |

## Permissions

✓ = allowed · 👁 = view only · own = only their own data · — = no access

| Entity / action | Public | Student | Academy | Owner | System |
|-----------------|--------|---------|---------|-------|--------|
| Reminders: send | — | — | — | ✓ (Remind: email + Phone alert) | ✓ (automatic) |

## API (Express, suggested)

| Method | Route / job | Does |
|--------|-------------|------|
| POST | `/api/owner/academies/:id/reminder` | Remind: the ready-made renewal reminder by email and Phone alert (D-88) |
| PUT | `/api/academy/phone` | { token }: this phone gets the academy's Phone alerts (D-88) |
| Job | daily at a fixed time (e.g. with node-cron) | Check plan end dates: 7/3/1 days before → reminder; past end date → read-only + expired message |
| Hook | after a student or assessment is created (backend) | Check usage: 80% and 100% alerts, once per trigger per period |

Failed sends are retried 3 times, then logged as "failed" (D-34).

## Depends on

M00 · WhatsApp API (Markitech has it) · email service (not chosen yet)

## Notes and open questions

- Message wording (templates) still to be written.
- WhatsApp Business API usually needs templates approved in advance; check this early.
