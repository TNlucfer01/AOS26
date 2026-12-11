AOS26

# M06 · Payments

> **Generated** from the step files on 2026-12-11. Hand-written parts: Purpose, API, Depends on, Notes.

## Purpose

See every Razorpay payment, month by month. No manual payments in V1 (D-31).

## User stories

| ID | User story | Persona | Priority | Why this priority |
|----|------------|---------|----------|-------------------|
| US-03 | As the owner, I want to see money received this month so that I know how the business is doing. | P-1 | Must | Morning job #2 |
| US-20 | As the owner, I want to export payments as CSV so that I can do accounts. | P-1 | Could | Nice for tax time |

## Acceptance criteria

#### US-03 Money this month
- Given Razorpay payments this calendar month, when I open the dashboard, then I see their total, and can click it to see each payment (academy, amount, date, what it was for). *(Razorpay only, D-31)*

## Screens (wireframes)

### S-09 · Payments (US-03, Razorpay only, D-31)

**Main action:** check this month's money.

```
+----------------+-----------------------------------------------------+
|   ...          |  Payments            Month [ Dec 2026 v ]  [ CSV ]  |
| ▸ Payments     |                                                     |
|   ...          |  Total this month:  ₹ 24,500   (6 payments)         |
|                |                                                     |
|                |  Date     Academy      For              Amount      |
|                |  ---------------------------------------------------|
|                |  10 Dec   Sri Abacus   Renew Standard   ₹ ___       |
|                |  08 Dec   Kids Math    +25 students     ₹ ___       |
|                |  02 Dec   Bright M.    New · Pro        ₹ ___       |
|                |  01 Dec   Sri Abacus   Competition:     ₹ ___       |
|                |                        Winter Cup (12)              |
+----------------+-----------------------------------------------------+
```
**Empty:** "No payments in December yet." `[CSV]` is a "Could" (US-20); it can be left out at first.

## Data

| Entity | Key fields | Created by | Owned by | Lifecycle |
|--------|-----------|-----------|----------|-----------|
| **Payment** | academy, amount, what for (new / renew / upgrade / add-on / **competition fee**: competition + registrations), Razorpay ID, status, date | System (Razorpay webhook) | Markitech | pending → paid / failed |

## Permissions

✓ = allowed · 👁 = view only · own = only their own data · — = no access

| Entity / action | Public | Student | Academy | Owner | System |
|-----------------|--------|---------|---------|-------|--------|
| Payments: view | — | — | own | ✓ all | |

## API (Express, suggested)

| Method | Route | Does |
|--------|-------|------|
| GET | `/api/owner/payments?month=2026-12` | Payments + total for that month |
| GET | `/api/owner/payments.csv?month=2026-12` | CSV export (Could, US-20) |

Payments are **created only by the Razorpay webhook** (M02, and later upgrades/renewals from the Academy app). There's no route to add one by hand.

Competition fees (M10) are payments too: "what for" = competition + number of students.

## Depends on

M00 · M02 (creates payments) · M10 (competition fees)
