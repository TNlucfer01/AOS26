AOS26

# Step 4 — Sitemap (Markitech website, release 1)

> **Why this step:** A sitemap is a map of every page and how the pages connect. It catches missing pages before we draw anything. Rule: every Must user story (US-xx) needs a page to live on.
>
> **Rewritten 2026-12-11** for the Markitech website (D-15). The old single-academy sitemap is replaced. Menu names agreed in D-29.

## Sitemap

```
PUBLIC (anyone with the link)
├── S-01 Owner login                                  US-01
│   └── S-02 Forgot password                          US-18 (Should)
└── S-03 Academy sign-up                              US-05
    ├── step 1: Academy details form
    ├── step 2: Choose package (1 of 3) + add-ons → total price
    ├── → Razorpay checkout (Razorpay's own page, not ours)
    └── S-04 Sign-up result (success: "login sent by WhatsApp + email" / failed: "try again")

OWNER (laptop, after login). Left menu, 7 items:
├── S-05 Dashboard                                    US-02, US-03, US-04
│      renewals pending (count + list) · money this month · active academies
│      + "Copy sign-up link" button (added in step 5, FL-03)
├── S-06 Academies (list with limit bars)             US-06
│   └── S-07 Academy detail                           US-07
│         tabs: Overview · Limits · Payments · History
│         ├── D-1 Change limits (dialog, reason required)   US-09
│         └── History tab: limit changes + reminders sent   US-19 (Should)
├── S-08 Packages (3 packages + add-on packs)         US-08
│   └── D-2 Edit package / add-on (dialog)
├── S-09 Payments (by month, Razorpay only)           US-03, US-20 (Could: CSV)
├── S-10 Question bank (9 levels + question count)    US-12
│   └── S-11 Level questions (table + search)         US-14, US-17
│       └── S-12 Add / edit question (fast entry)     US-13, US-14
├── S-13 Students (all academies, search + filters)   US-15
│   └── S-14 Student portfolio (view-only)            US-16
└── S-15 Competitions (list)                          US-24
    ├── S-16 Create / edit competition                US-23
    └── S-17 Competition page                         US-25, US-29, US-30
          details · numbers · students table (filters + refresh)
          after the exam: marks, ranks, certificates
          └── D-3 Release results (dialog: now / at a time)   US-29

SYSTEM (no screen, runs in the background)
├── Reminders by email + WhatsApp                     US-11 (results shown in S-07 History tab)
└── Competitions: send exam details, delete unpaid when the exam opens,
    open/close exam, mark, rank                       US-27, US-28 (shown on S-17)

OTHER APPS (designed later)
├── Academy app: register students for a competition + pay   US-26
└── Student app: take the competition exam                  US-28
```

**D-n = dialog**, a small pop-up window over the page. *Why dialogs here:* short tasks like "change a limit" don't need their own page, and you stay where you were.

## Screen list

| ID | Screen | Roles | Stories | Purpose |
|----|--------|-------|---------|---------|
| S-01 | Owner login | Owner | US-01 | Get in securely |
| S-02 | Forgot password | Owner | US-18 | Reset by email |
| S-03 | Academy sign-up | Public (new academy) | US-05 | Details → package → pay |
| S-04 | Sign-up result | Public | US-05 | Show success or failure clearly |
| S-05 | Dashboard | Owner | US-02, 03, 04 | Morning check in under 1 minute |
| S-06 | Academies | Owner | US-06 | Spot academies near limits or expiry |
| S-07 | Academy detail | Owner | US-07, 09, 19 | Everything about one academy |
| S-08 | Packages | Owner | US-08 | Manage the 3 packages and add-ons |
| S-09 | Payments | Owner | US-03, 20 | All Razorpay payments, by month |
| S-10 | Question bank | Owner | US-12 | Progress towards 1000 per level |
| S-11 | Level questions | Owner | US-14, 17 | Find, fix and delete questions |
| S-12 | Add / edit question | Owner | US-13, 14 | Fast typing: Enter = save and next |
| S-13 | Students | Owner | US-15 | Find any student in any academy |
| S-14 | Student portfolio | Owner | US-16 | View-only: details, graph, marks |
| S-15 | Competitions | Owner | US-24 | All competitions: status, seats, paid |
| S-16 | Create / edit competition | Owner | US-23 | Set levels, times, seats, fee |
| S-17 | Competition page | Owner | US-25, 29, 30 | Follow registrations; after the exam: marks, ranks, release, certificates |

## Check: does every Must story have a home?

| Must stories | Screen |
|--------------|--------|
| US-01 | S-01 |
| US-02, US-03, US-04 | S-05 (US-03 details in S-09) |
| US-05 | S-03, S-04 |
| US-06 | S-06 |
| US-07, US-09 | S-07 (+ D-1) |
| US-08 | S-08 (+ D-2) |
| US-11 | Background; shown in S-07 History |
| US-12 | S-10 |
| US-13, US-14 | S-11, S-12 |
| US-15 | S-13 |
| US-16 | S-14 |
| US-23 | S-16 |
| US-24 | S-15 |
| US-25, US-29, US-30 | S-17 (+ D-3) |
| US-26 | Academy app (later) |
| US-27, US-28 | Background; shown on S-17 (exam itself in the Student app) |

All 23 Must stories have a home. ✅ (step gate 4)

## How screens link to each other

- Dashboard renewal row → **S-07 Academy detail**
- Dashboard "money this month" → **S-09 Payments** (filtered to this month)
- Academy detail "Students: 84" → **S-13 Students** filtered to that academy
- Student portfolio shows the academy name → links to **S-07**
- Dashboard money / S-09 Payments: competition fees show as "Competition: <name> (12 students)"
- S-17 students table: student name → **S-14**, academy name → **S-07**

*Why:* the owner should always be able to jump from a number to the list behind it.

## Naming decisions

| Label | Why |
|-------|-----|
| Academies | The word Aathi's notes use for customers |
| Packages | "Package" is used in the SaaS note; simpler than "plans/subscriptions" |
| Payments | Plain word; Razorpay payments only for now (D-31) |
| Question bank | Used everywhere in the notes |
| Students | Plain word; it's clear the list spans all academies |
| Renewals pending | Aathi's own words from the dashboard answer |
| Competitions | The word used in the Obsidian notes |
