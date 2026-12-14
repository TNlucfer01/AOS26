AOS26

# M04 · Academies and limits

> **Generated** from the step files on 2026-12-11. Hand-written parts: Purpose, API, Depends on, Notes.

## Purpose

See every academy with its limits, open one academy's details, and change its limits by hand with a logged reason.

## User stories

| ID | User story | Persona | Priority | Why this priority |
|----|------------|---------|----------|-------------------|
| US-06 | As the owner, I want a list of academies with their limits as progress bars so that I spot who is near a limit. | P-1 | Must | Core SaaS control |
| US-07 | As the owner, I want an academy's detail page (name, logo, description, students, assessments so far, plan, payments) so that I can answer their questions. | P-1 | Must | Support |
| US-09 | As the owner, I want to change one academy's limits by hand, with a logged reason, so that I can handle deals and fix mistakes. | P-1 | Must | D-24 |
| US-19 | As the owner, I want to see a log of every limit change and reminder sent so that I can check what happened. | P-1 | Should | Data is stored anyway (US-09, US-11); the screen can wait |

## Acceptance criteria

#### US-06 Academies list
- Each row shows: name, package, students used/limit, assessments used/limit this month, days left. Bars turn amber at 80% and red at 100%.

#### US-09 Limit override
- Given I change a limit, when I save, then a reason is required and the change is logged (who, when, old → new).

## Flows

### FL-04 · Change one academy's limits (P-1, US-06, 07, 09, D-24)

```mermaid
flowchart TD
  A[Start: S-06 Academies] --> B[Click an academy]
  B --> C[S-07 Academy detail, Limits tab]
  C --> D[Change limits button]
  D --> E[D-1 dialog: students, assessments per month, end date + reason]
  E --> F{Reason filled and numbers valid?}
  F -- No --> F1[Show error, keep input] --> E
  F -- Yes --> G{New limit lower than what they already use?}
  G -- Yes --> G1[Warning: they have 84 students, new limit 50. They can't add new students until under the limit. Nothing is deleted] --> H{Confirm?}
  H -- No --> E
  H -- Yes --> I
  G -- No --> I[Save. Log old to new + reason in History]
  I --> J[Limits tab shows new bars. Saved ✓]
  E -- Cancel --> C
```

| Case | What the user sees | What happens next |
|------|--------------------|-------------------|
| No reason typed | "Please add a reason" | Can't save |
| New limit below current use | Warning before saving *(agreed, D-34: follows SaaS rule 2, never cut work in half)* | Existing students/assessments keep working; only new ones are blocked |
| Moving the end date into the past | "End date can't be in the past" *(agreed, D-34)* | Fix date |
| Academy expired (read-only) | Banner "Expired on 3 Dec, read-only" | Extending the end date re-opens it |

## Screens (wireframes)

### S-06 · Academies (US-06)

**Main action:** spot academies near a limit or expiry.

```
+----------------+-----------------------------------------------------+
|   Dashboard    |  Academies (6)                                      |
| ▸ Academies    |  [ Search academy...      ]  Status [All v]         |
|   ...          |                                                     |
|                |  Academy     Package   Students      Tests/month  Ends    |
|                |  ------------------------------------------------------- |
|                |  Sri Abacus  Standard  ▓▓▓▓▓▓▓▓░ 84/100  ▓▓▓░░ 12/30  2d ago  |
|                |  Kids Math   Basic     ▓▓▓▓▓▓▓▓▓ 50/50!  ▓▓▓▓░ 8/10   3 days  |
|                |  Bright M.   Pro       ▓▓░░░░░░░ 40/200  ▓░░░░ 9/60   6 days  |
+----------------+-----------------------------------------------------+
Bars: normal under 80% · amber 80–99% · red at 100% (shown with "!" so it doesn't rely on colour only)
```

| State | What shows |
|-------|-----------|
| Empty | "No academies yet. Share your sign-up link" |
| No search match | "No academies match 'xyz'. Clear search" |

**Notes:** status filter = All / Active / Expiring soon / Expired. Click a row → S-07.

### S-07 · Academy detail (US-07, 09, 19)

**Main action:** Change limits.

```
+----------------+-----------------------------------------------------+
|   Dashboard    |  < Academies                                        |
| ▸ Academies    |  [logo] Sri Abacus                [ Change limits ] | <- main
|   ...          |         "Abacus classes for kids since 2015"        |
|                |         Owner: R. Kumar · +91 98xxx · WhatsApp ✓    |
|                |  ⚠ Expired on 9 Dec · read-only                     |
|                |                                                     |
|                |  [Overview] [Limits] [Payments] [History]           |
|                |  ---------------------------------------------------|
|                |  Overview                                           |
|                |   Students        84   (→ view in Students)         |
|                |   Assessments     46 so far                         |
|                |   Package         Standard · since 10 Oct           |
|                |   Ends            9 Dec 2026                        |
+----------------+-----------------------------------------------------+

Tabs:
 Limits   → each limit with a bar: Students 84/100, Tests this month 12/30, End date
 Payments → table: date, amount, what for (package / add-on), Razorpay ID
 History  → list: "10 Dec · Limit students 100→120 · reason: festival offer"
            "9 Dec · WhatsApp reminder sent ✓"  "8 Dec · 80% alert ✗ failed"
```

#### D-1 · Change limits (dialog)

```
+--------------------------------------------+
| Change limits · Sri Abacus             [x] |
|--------------------------------------------|
| Students            [ 100 ] → [ 120   ]    |
| Tests per month     [  30 ] → [  30   ]    |
| End date        9 Dec 2026 → [ 9 Jan 27 ]  |
| Reason *                                   |
| [ Festival offer                        ]  |
|                                            |
| ⚠ (only if lower than use) They have 84    |
|   students. New limit 50. Nothing is       |
|   deleted; they just can't add new ones.   |
|                                            |
|              [ Cancel ]  [ Save changes ]  | <- main
+--------------------------------------------+
```

## Data

| Entity | Key fields | Created by | Owned by | Lifecycle |
|--------|-----------|-----------|----------|-----------|
| **Academy** | Academy app | Only **its own** students, assessments, results, plan; open competitions, and its own registrations and payments |
| **Academy** | name, logo, description, owner name, phone, WhatsApp, email, address, login, status | Public (sign-up) | Markitech (data), academy (day-to-day) | paying → **active** → **expired (read-only)** → active again on renewal. Expired is worked out from the plan end date each time, not stored (D-70) |
| **Subscription** | academy, package, months (1/3/6/12), add-ons, start, end, **price locked at purchase** | System (after payment) | Academy | active → ended |
| **Limit override** | academy, what changed, old → new, reason, date | Owner | Markitech | — (log, never edited) |

## Permissions

✓ = allowed · 👁 = view only · own = only their own data · — = no access

| Entity / action | Public | Student | Academy | Owner | System |
|-----------------|--------|---------|---------|-------|--------|
| Academy: view | — | — | own | ✓ all | |
| Academy: edit profile | — | — | own | ✓ | |
| Academy limits: change | — | — | — (only by buying) | ✓ (with reason) | ✓ (on payment) |

## API (Express, suggested)

| Method | Route | Does |
|--------|-------|------|
| GET | `/api/owner/academies?search=&status=` | List with usage numbers for the bars |
| GET | `/api/owner/academies/:id` | Detail: profile, plan, usage |
| PATCH | `/api/owner/academies/:id/limits` | `{ students, assessmentsPerMonth, endDate, reason }`; reason required; writes a Limit override row |
| GET | `/api/owner/academies/:id/history` | Limit changes + reminders sent (US-19) |

## Depends on

M00 · M06 Payments (Payments tab) · M07 Reminders (History tab)

## Notes and open questions

- Lowering a limit below current use only warns; nothing is deleted (D-34).
- Usability fixes: U-10 "Saving…" state, U-11 shared progress bar.
