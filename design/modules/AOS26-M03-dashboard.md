AOS26

# M03 · Dashboard

> **Generated** from the step files on 2026-12-11. Hand-written parts: Purpose, API, Depends on, Notes.

## Purpose

The owner's morning check: renewals pending, money this month, active academies, and the sign-up link to share.

## User stories

| ID | User story | Persona | Priority | Why this priority |
|----|------------|---------|----------|-------------------|
| US-02 | As the owner, I want to see renewals pending (count + list) so that I know who to follow up with today. | P-1 | Must | Morning job #1 |
| US-03 | As the owner, I want to see money received this month so that I know how the business is doing. | P-1 | Must | Morning job #2 |
| US-04 | As the owner, I want to see the number of active academies so that I see growth at a glance. | P-1 | Must | Morning job #3 |
| US-22 | As the owner, I want charts of academy growth over months. | P-1 | Could | Only 5–6 academies in year 1 |

## Acceptance criteria

#### US-02 Renewals pending
- Given an academy's plan ends within 7 days, or has already expired, when I open the dashboard, then it appears in the list with days left (or "expired X days ago") and a WhatsApp/email button. *(D-26: no grace period)*

#### US-03 Money this month
- Given Razorpay payments this calendar month, when I open the dashboard, then I see their total, and can click it to see each payment (academy, amount, date, what it was for). *(Razorpay only, D-31)*

#### US-04 Active academies
- "Active" = plan paid and not expired. *(agreed, D-27; no grace period, D-26)*

## Flows

### FL-03 · Morning check + send renewal reminder (P-1, US-02, 03, 04, D-32)

```mermaid
flowchart TD
  A[Start: S-05 Dashboard] --> B[See: renewals pending, money this month, active academies]
  B --> C{Anyone in renewals pending?}
  C -- No --> C1[No renewals due this week ✓] --> Z[End]
  C -- Yes --> D[Row: academy, package, days left or expired X days ago]
  D --> E{Action}
  E -- Remind: email + Phone alert --> F{Sent OK?}
  F -- Yes --> F1[Sent ✓ + time. Logged in History] --> Z
  F -- No --> F2[Couldn't send. Try again] --> D
  E -- Open academy --> G[S-07 Academy detail]
  B --> H[Click money this month] --> I[S-09 Payments, this month]
  B --> J[Click active academies] --> K[S-06 Academies, filter Active]
```

| Case | What the user sees | What happens next |
|------|--------------------|-------------------|
| Empty: no academies yet | "No academies yet. Share your sign-up link" + copy-link button | Owner shares the link |
| Empty: no renewals due | "No renewals due this week ✓" | Nothing to do |
| No payments this month | "₹0 this month" (not a blank box) | — |
| Reminder already sent today | Button shows "Sent today 9:14" but can still be clicked *(agreed, D-34)* | Avoids spamming by accident, still allows a second nudge |
| Email or Phone alert can't go | What happened to each, such as "Phone alert not sent: no phone gets its alerts yet." | The other one still goes (D-88) |

## Screens (wireframes)

### S-05 · Dashboard (US-02, 03, 04, FL-03)

**Main action:** follow up on renewals.

```
+----------------+-----------------------------------------------------+
| ▸ Dashboard    |  Thu, 11 Dec 2026             [ Copy sign-up link ]  |
|   Academies    |                                                     |
|   Packages     |  +--------------+ +---------------+ +--------------+ |
|   Payments     |  | RENEWALS     | | MONEY THIS    | | ACTIVE       | |
|   Question bank|  | PENDING      | | MONTH         | | ACADEMIES    | |
|   Students     |  |     3        | |  ₹ 24,500     | |     5        | |
|                |  +--------------+ +---------------+ +--------------+ |
|                |     (click)         (→ Payments)      (→ Academies)  |
|                |                                                     |
|                |  Renewals pending                                   |
|                |  +-------------------------------------------------+|
|                |  | Academy       Package    Ends        Action     ||
|                |  |-------------------------------------------------||
|                |  | Sri Abacus    Standard   Expired 2d  [WhatsApp] ||  <- main
|                |  | Kids Math     Basic      in 3 days   [WhatsApp] ||
|                |  | Bright Minds  Pro        in 6 days   Sent 9:14  ||
|                |  +-------------------------------------------------+|
+----------------+-----------------------------------------------------+
```

| State | What shows |
|-------|-----------|
| No academies yet | Cards show 0; table area: "No academies yet. Share your sign-up link" + `[Copy sign-up link]` |
| No renewals | "No renewals due this week ✓" |
| Reminder sent | Button turns into "Sent 9:14" (still clickable, D-34) |
| Send failed | Row shows "Couldn't send · Try again" |
| Loading | Grey blocks where numbers will appear |

**Notes:** expired rows sort to the top. Clicking an academy name opens S-07. Under the cards is the revenue chart of S-09 (7 days, 30 days, 3 months, 12 months), for every academy (D-92). Last come three cards (D-94): renewals (renewed, not renewed, expected in the next 30 days), **Academies that have gone quiet** with Remind, and **Messages that didn't arrive** with the reason and Resend.

## API (Express, suggested)

| Method | Route | Does |
|--------|-------|------|
| GET | `/api/owner/dashboard` | Returns `{ renewalsPending: [...], moneyThisMonth, activeAcademies }` in one call |

The Remind button calls M07's route `POST /api/owner/academies/:id/reminder`.

## Depends on

M00 · M04 Academies (data) · M06 Payments (money) · M07 Reminders (Remind button)

## Notes and open questions

- Renewals pending = plan ends within 7 days, or already expired (D-26). Expired rows first.
- Usability fixes: U-04 "WhatsApp" label, U-12 today's date instead of "Good morning".
