AOS26

# Step 6 — Wireframes (Markitech website, release 1)

> **Why this step:** A wireframe is a rough sketch of a screen: what goes where and what matters most. No colour, no fonts, no polish. It's cheap to change, so we fix layout problems here instead of in code.
>
> **How to read them:** `[ Button ]` = button, `[ text...   ]` = input box, `[All v]` = dropdown, `( )` = radio choice, `[x]` = checkbox, `▓▓▓░░` = progress bar, `<- main action` = the one thing this screen is for.
>
> **Devices:** owner screens = laptop (A-11). Sign-up screens S-03/S-04 = **phone first**, because academy owners live on their phones (they use the Academy app).

## Screen list

| ID | Screen | Device | Layout |
|----|--------|--------|--------|
| S-00 | Owner shell (menu + header) | Laptop | Shared by S-05 to S-17 |
| S-01 | Owner login | Laptop | Own |
| S-02 | Forgot password | Laptop | Reuses S-01 layout |
| S-03 | Academy sign-up (2 steps) | Phone | Own |
| S-04 | Sign-up result | Phone | Own |
| S-05 | Dashboard | Laptop | Shell |
| S-06 | Academies | Laptop | Shell |
| S-07 | Academy detail (+ D-1) | Laptop | Shell |
| S-08 | Packages (+ D-2) | Laptop | Shell |
| S-09 | Payments | Laptop | Shell |
| S-10 | Question bank | Laptop | Shell |
| S-11 | Level questions | Laptop | Shell |
| S-12 | Add / edit question | Laptop | Panel inside S-11 |
| S-13 | Students | Laptop | Shell |
| S-14 | Student portfolio | Laptop | Shell |
| S-15 | Competitions | Laptop | Shell |
| S-16 | Create / edit competition | Laptop | Shell |
| S-17 | Competition page (+ D-3) | Laptop | Shell |

---

## S-00 · Owner shell (shared layout)

**Purpose:** the same frame on every owner page, so the owner never gets lost.

```
+----------------------------------------------------------------------+
| ABACUS ONLINE · Markitech                         Owner ▾  [Log out] |
|----------------+-----------------------------------------------------|
| ▸ Dashboard    |  Page title                     [ Page main action ] |
|   Academies    |                                                     |
|   Packages     |  ...page content...                                 |
|   Payments     |                                                     |
|   Question bank|                                                     |
|   Students     |                                                     |
|   Competitions |                                                     |
|                |                                                     |
|                |                                                     |
+----------------+-----------------------------------------------------+
```
**Notes:** the current page is marked `▸`. Competitions is part of release 1 (D-51). The main action always sits **top-right** of the page, so the eye learns where to look.

---

## S-01 · Owner login (US-01)

**Main action:** Log in.

```
+----------------------------------------------------------------------+
|                                                                      |
|                        ABACUS ONLINE · Markitech                     |
|                                                                      |
|                   +------------------------------+                   |
|                   | Email                        |                   |
|                   | [ owner@markitech.in       ] |                   |
|                   | Password                     |                   |
|                   | [ ••••••••              👁 ] |                   |
|                   |                              |                   |
|                   | [         Log in          ]  |  <- main action   |
|                   |        Forgot password?      |                   |
|                   +------------------------------+                   |
+----------------------------------------------------------------------+
```

| State | What shows |
|-------|-----------|
| Error | Red line above the button: "Wrong email or password" |
| Locked (D-27) | "Too many tries. Try again in 15 minutes." Button disabled with countdown |
| Loading | Button says "Logging in…" and can't be clicked twice |

**S-02 Forgot password** reuses this box: one email field + `[ Send reset link ]`, then "If this email exists, a link is on its way (valid 1 hour)."

---

## S-03 · Academy sign-up (US-05) — phone

**Main action:** Continue → Pay.

```
Step 1 of 2                          Step 2 of 2
+------------------------------+     +------------------------------+
| ABACUS ONLINE                |     | < Back              Step 2/2 |
| Join as an academy           |     | Choose your package          |
| ●───○  Details › Package     |     | ●───●                        |
|------------------------------|     |------------------------------|
| Academy name *               |     | ( ) Basic        ₹ ___ /mo   |
| [                          ] |     |     50 students · 10 tests   |
| Owner name *                 |     | (•) Standard     ₹ ___ /mo   |
| [                          ] |     |     100 students · 30 tests  |
| Phone *                      |     | ( ) Pro          ₹ ___ /mo   |
| [ +91                      ] |     |     200 students · 60 tests  |
| WhatsApp *  [x] same as phone|     |------------------------------|
| [ +91                      ] |     | Add-ons (optional)           |
| Email *                      |     | [ ] +25 students    ₹ ___    |
| [                          ] |     | [ ] +10 tests       ₹ ___    |
| Address *                    |     |------------------------------|
| [                          ] |     | Months (1) (3) (6) (12)      |
| Short description            |     |                              |
| [                          ] |     | Total            ₹ ____      |
| Logo (optional, JPG/PNG 2MB) |     |                              |
| [ Upload logo ]              |     | [   Pay ₹ ____ securely   ]  | <- main
|                              |     |   Payments by Razorpay 🔒    |
| [        Continue        ]   |     +------------------------------+
+------------------------------+
```
*Package names, limits and prices above are **placeholders**. Pricing is still parked.*

| State | What shows |
|-------|-----------|
| Field error | Red text under that field; nothing typed is lost |
| Duplicate (D-33) | Box at top: "This phone/email is already registered. Log in to the Academy app instead." |
| Sign-up closed (no prices set, D-34) | Whole page: "Sign-up opens soon. Contact Markitech on WhatsApp." |
| Paying | Button: "Opening payment…" and disabled |

**Notes:** "WhatsApp same as phone" is ticked by default (*why:* most people use the same number, so one less box to type). The total updates as soon as anything changes.

---

## S-04 · Sign-up result (US-05) — phone

**Main action:** Download the Academy app.

```
Success                              Failed
+------------------------------+     +------------------------------+
|              ✓               |     |              !               |
|   Welcome, Sri Abacus!       |     |  Payment didn't go through   |
|                              |     |                              |
| Your login has been sent to: |     | No money was taken.          |
|  WhatsApp  +91 98xxx xx210   |     | Your details are saved.      |
|  Email     sr***@gmail.com   |     |                              |
|                              |     | [       Try again        ]   | <- main
| Next: get the Academy app    |     |   Need help? WhatsApp us     |
| [   Get the Academy app   ]  | <- main                            |
|                              |     +------------------------------+
| Package: Standard · 1 month  |
| Receipt sent by email        |
+------------------------------+
```

| State | What shows |
|-------|-----------|
| Confirming (U-02) | Spinner + "Confirming your payment… please don't close this page". Shown while the server waits for Razorpay's webhook, then switches to Success or Failed |

---

## S-05 · Dashboard (US-02, 03, 04, FL-03)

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

---

## S-06 · Academies (US-06)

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

---

## S-07 · Academy detail (US-07, 09, 19)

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
            "9 Dec · Reminder emailed ✓"  "8 Dec · 80% alert ✗ failed"
```

### D-1 · Change limits (dialog)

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

---

## S-08 · Packages (US-08, D-22, D-29)

**Main action:** edit a package.

```
+----------------+-----------------------------------------------------+
|   ...          |  Packages                         [ + New add-on ]  |
| ▸ Packages     |                                                     |
|   ...          |  +-------------+ +-------------+ +-------------+    |
|                |  | BASIC       | | STANDARD    | | PRO         |    |
|                |  | ₹ ___ /mo   | | ₹ ___ /mo   | | ₹ ___ /mo   |    |
|                |  | 50 students | | 100 students| | 200 students|    |
|                |  | 10 tests/mo | | 30 tests/mo | | 60 tests/mo |    |
|                |  | 2 academies | | 3 academies | | 1 academy   |    |
|                |  | [  Edit  ]  | | [  Edit  ]  | | [  Edit  ]  |    | <- main
|                |  +-------------+ +-------------+ +-------------+    |
|                |                                                     |
|                |  Add-on packs                                       |
|                |  Name           Gives          Price   On sign-up   |
|                |  +25 students   25 students    ₹ ___   Shown [Edit] |
|                |  +10 tests      10 tests/mo    ₹ ___   Hidden [Edit]|
+----------------+-----------------------------------------------------+
```

### D-2 · Edit package / add-on (dialog)
Fields: name, price, students, tests per month (package) **or** what it gives (add-on), and "Show on sign-up" toggle for add-ons.
If academies already use it and the price changes: "3 academies keep the old price until they renew."

| State | What shows |
|-------|-----------|
| Prices not set | Cards show "Price not set" and a banner: "Sign-up is closed until all 3 prices are set" |

---

## S-09 · Payments (US-03, Razorpay only, D-31)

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

---

## S-10 · Question bank (US-12)

**Main action:** open a level that needs questions.

```
+----------------+-----------------------------------------------------+
|   ...          |  Question bank                                      |
| ▸ Question bank|  Goal: 1000 per level                               |
|   ...          |                                                     |
|                |  Level        Questions   Progress                  |
|                |  ---------------------------------------------------|
|                |  Pre-level    1000 ✓      ▓▓▓▓▓▓▓▓▓▓                |
|                |  Level 1       640        ▓▓▓▓▓▓░░░░                |
|                |  Level 2       210        ▓▓░░░░░░░░                |
|                |  Level 3         0        ░░░░░░░░░░  [Start]       |
|                |  ...                                                |
|                |  Level 8         0        ░░░░░░░░░░  [Start]       |
|                |                                                     |
|                |  Total: 1,850 of 9,000                              |
+----------------+-----------------------------------------------------+
```
**Notes:** click any row → S-11. The total line shows overall progress towards A-12 (~9,000 questions).

---

## S-11 · Level questions + S-12 Add / edit question (US-13, 14, 17)

**Main action:** add questions fast. S-12 is a **panel at the top** of S-11, not a separate page. *Why:* you see the list grow while typing, and never wait for a page to load.

```
+----------------+-----------------------------------------------------+
|   ...          |  < Question bank   Level 2 · 210 questions          |
| ▸ Question bank|                                                     |
|   ...          |  +- Add question ----------------------------------+|
|                |  | Type ( ) Add/Sub  (•) Multiply  ( ) Divide      ||
|                |  | Numbers  [ 34 ] [ x ] [ 7 ]  [+ row]            ||
|                |  | Answer   [ 238 ]                                ||
|                |  |            Enter = save & next · Esc = close    ||  <- main
|                |  |   Saved ✓ (#211)                                ||
|                |  +-------------------------------------------------+|
|                |                                                     |
|                |  [ Search numbers or answer...  ]  Type [All v]     |
|                |  #     Question            Answer  Type             |
|                |  211   34 × 7              238     Multiply  ✎ 🗑   |
|                |  210   45 + 12 − 8          49     Add/Sub   ✎ 🗑   |
|                |  209   96 ÷ 4               24     Divide    ✎ 🗑   |
+----------------+-----------------------------------------------------+
Add/Sub numbers go in rows (each row can be + or −), e.g.:  [ 45 ] [+ 12 ] [− 8 ]  [+ row]
```

| State | What shows |
|-------|-----------|
| Empty level | "No questions yet in Level 3. Add the first one" (panel already open) |
| Bad answer | Answer box red: "Answer must be a number" |
| Duplicate (D-34) | "This looks like #212, save anyway?  [Save] [Cancel]" |
| Save failed | "Not saved, check connection". Input kept |
| Edit (✎) | The panel fills with that question; button reads "Save changes" |
| Delete (🗑) | Confirm: "Delete this question? Past results still show it." (D-30) |

**Keyboard:** Tab moves box to box, Enter saves, the type stays selected, the cursor jumps back to the first number.

**Questions to check (D-94):** a card above the list, only when there are some: the questions at least half of the students got wrong or skipped, with how many tried them, and Edit.

---

## S-13 · Students (US-15)

**Main action:** find a student.

```
+----------------+-----------------------------------------------------+
|   ...          |  Students (412)                                     |
| ▸ Students     |  [ Search name or roll no...  ]                     |
|                |  Academy [All v]   Level [All v]                    |
|                |                                                     |
|                |  Name          Roll no   Academy      Level  Last test |
|                |  ------------------------------------------------------|
|                |  Asha K.       AB10042   Sri Abacus   L2     92% · 3 Dec |
|                |  Ravi M.       AB10107   Kids Math    L1     —           |
+----------------+-----------------------------------------------------+
View only: no edit or delete anywhere.
```
**Empty:** "No students yet. They appear when academies add them." **No match:** "No students match. Clear filters."

---

## S-14 · Student portfolio (US-16) — view-only

**Main action:** none (read only). Most important: the growth graph.

```
+----------------+-----------------------------------------------------+
|   ...          |  < Students                                         |
| ▸ Students     |  Asha K. · AB10042 · Level 2                        |
|                |  Academy: Sri Abacus (→)  Parent: S. K. · +91 9xxx  |
|                |                                                     |
|                |  Growth                                             |
|                |  100%|         •    •                               |
|                |      |    •  •                                      |
|                |   50%| •                                            |
|                |      +---------------------------- tests            |
|                |      accuracy ─── time ┄┄┄                          |
|                |                                                     |
|                |  Tests                                              |
|                |  Date     Test name       Level  Marks   Time       |
|                |  03 Dec   Monthly Dec     L2     46/50   08:12      |
|                |  02 Nov   Monthly Nov     L1     44/50   09:40      |
|                |                                                     |
|                |  Level history                                      |
|                |  Date     Change              Note                  |
|                |  05 Nov   Level 1 → Level 2   Passed level 1        |
+----------------+-----------------------------------------------------+
```
**No tests:** graph area says "No tests yet" (not an empty chart).
**Level:** the one the student sat that test at, never every level it was sent to (D-83, D-92).
**Level history:** every Level change, newest first, with its note (D-97). None: "No level changes yet".

---

## S-15 · Competitions (US-24)

**Main action:** New competition.

```
+----------------+-----------------------------------------------------+
|   ...          |  Competitions (3)              [ + New competition ]|
| ▸ Competitions |  [ Search competition...  ]  Status [All v]         |
|                |                                                     |
|                |  Name           Exam            Status         Seats    Paid |
|                |  ----------------------------------------------------------- |
|                |  Winter Cup 26  20 Dec 10:00    Registration   140/200   96  |
|                |  Level Sprint   05 Jan 16:00    Draft            0/100    0  |
|                |  Diwali Champ.  02 Nov 10:00    Results out    180/180  180  |
+----------------+-----------------------------------------------------+
```

| State | What shows |
|-------|-----------|
| Empty | "No competitions yet. Create the first one" + `[+ New competition]` |
| No search match | "No competitions match 'xyz'. Clear search" |

**Notes:** status filter = All / Draft / Registration / Exam live / Marked / Results out. Click a row → S-17.

---

## S-16 · Create / edit competition (US-23)

**Main action:** Open registration.

```
+----------------+-----------------------------------------------------+
|   ...          |  < Competitions                                     |
| ▸ Competitions |  New competition                                    |
|                |                                                     |
|                |  Name         [ Winter Cup 2026                ]    |
|                |  Description  [ Open to all levels...          ]    |
|                |                                                     |
|                |  Questions    [ 100 ] per level                     |
|                |  All levels: Pre-level to Level 8 (D-59)            |
|                |                                                     |
|                |  Exam day     [ 20 Dec 2026 ]                       |
|                |  From [ 09:00 ] to [ 21:00 ]  → 12 one-hour slots   |
|                |  Time limit   [ 15 ] minutes per student            |
|                |  Seats        [ 600 ] in total (any slot)           |
|                |  Fee          ₹ [ 150 ] per student                 |
|                |                                                     |
|                |  Registration + payment until 20 Dec 09:00 → Exam   |
|                |  20 Dec 10:00–12:00 → Results: you decide later     |
|                |                                                     |
|                |              [ Save draft ]  [ Open registration ]  |
+----------------+-----------------------------------------------------+
```

| State | What shows |
|-------|-----------|
| Wrong time order | Red message under the bad time; buttons still visible, save blocked |
| Not enough questions | Under the questions box: "Only 12 questions in L8" |
| New hours would drop a slot students are registered in | Under the From or To box: "1 student is registered in 11:00–12:00. Keep that slot, or ask the academy to move them first." *(D-82)* |
| Editing after payments | Fee box locked with "Fee can't change after payments" *(agreed, D-58)* |
| Saving | "Opening…" and buttons disabled |

**Notes:** the one-line **timeline** above the buttons (U-14) lets the owner check the order of dates at a glance. Forms put the main action at the **bottom right**, after the fields.

---

## S-17 · Competition page (US-25, 29, 30)

**Main action:** changes with the status. Before the exam: **Edit**. After marking: **Release results**.

**A. Before the exam (registration open)**

```
+----------------+-----------------------------------------------------+
|   ...          |  < Competitions                                     |
| ▸ Competitions |  Winter Cup 2026 · Registration open       [ Edit ] |
|                |  Exam 20 Dec 09:00–21:00 · 12 slots · 15 min · ₹150  |
|                |  Pay until 09:00 · Results: not set                 |
|                |                                                     |
|                |  +---------+ +---------+ +---------+ +-----------+  |
|                |  | SEATS   | | PAID    | | UNPAID  | | RECEIVED  |  |
|                |  | 140/200 | |   96    | |   44    | | ₹ 14,400  |  |
|                |  +---------+ +---------+ +---------+ +-----------+  |
|                |                                                     |
|                |  Students  [ Search... ] Academy[All v] Level[All v] |
|                |            Paid[All v]        Updated 10:42 [↻ Refresh] |
|                |  Name      Academy      Level  Slot   Payment       |
|                |  ---------------------------------------------------|
|                |  Asha K.   Sri Abacus   L2     10:00  ✓ Paid        |
|                |  Ravi M.   Kids Math    L1     14:00  ○ Unpaid      |
+----------------+-----------------------------------------------------+
```

**Not entered yet (D-94):** while registration is open, a card above the students says how many academies have entered nobody and how many seats are left. Show opens the list, with Remind on each.

**B. After the exam (marked, results not released)**

```
+----------------+-----------------------------------------------------+
|   ...          |  < Competitions                                     |
| ▸ Competitions |  Winter Cup 2026 · Marked, results not released     |
|                |                                [ Release results ]  |
|                |  Sat: 171 · Absent: 9 · Results: only you can see   |
|                |                                                     |
|                |  Level[L2 v]  Marks [≥ 25 ]  Academy[All v]  [↻]    |
|                |                         [ Print certificates (12) ] |
|                |  Rank in L2  Name      Academy      Marks  Time     |
|                |  ---------------------------------------------------|
|                |  1           Asha K.   Sri Abacus   30/30  06:12    |
|                |  2           Meena R.  Kids Math    30/30  07:40    |
|                |  3=          Arun S.   Bright M.    28/30  09:05    |
|                |  3=          Divya P.  Sri Abacus   28/30  09:05    |
+----------------+-----------------------------------------------------+
```

| State | What shows |
|-------|-----------|
| No registrations yet | "No students registered yet. Academies register from the Academy app" |
| Exam live | Status "Exam live · slot 10:00 · 12 still inside"; Edit hidden; Slot filter shows the count per slot |
| Results time set | Status "Results out on 22 Dec 18:00" + `[Change release time]` |
| Results released | Status "Results out ✓"; the Release button is gone |
| Nobody sat | "No results to print"; Print disabled |

**Notes:** "Rank in L2" (not just "Rank") because ranking is per level (U-18). Payment uses an icon + word, never colour alone (U-17). Student name → S-14, academy → S-07.

### D-3 · Release results (dialog)

```
+------------------------------------------+
| Release results · Winter Cup 2026        |
|                                          |
| ( ) Now                                  |
| (•) At  [ 22 Dec 2026 ] [ 18:00 ]        |
|                                          |
| Academies and students will see marks    |
| and ranks for 171 students from then.    |
| This can't be undone.                    |
|                       [ Cancel ] [ Save ]|
+------------------------------------------+
```

---

## Usability fixes applied (from step 7, approved 2026-12-11)

These win over anything the sketches above still show:

| Fix | Screen | Change |
|-----|--------|--------|
| U-02 | S-04 | "Confirming your payment…" state (added above) |
| U-03 | All | Say **"Assessments"** everywhere. Where a sketch says "tests" (S-03, S-06, S-07, D-1, S-08, S-14), read "assessments" |
| U-04 | S-05 | Button shows the WhatsApp icon + "WhatsApp" (sketch updated); tooltip "Send renewal reminder on WhatsApp" |
| U-05 | S-11 | After confirming a delete: "Deleted · **Undo**" bar for 10 seconds; the real delete happens after |
| U-07 | S-03 | "Questions? WhatsApp us" link at the bottom of both sign-up steps |
| U-09 | S-03 | Phone must be 10 digits, email must look valid. Step 2 shows "Login will be sent to +91 98xxx 10210 · sr***@gmail.com" above the Pay button |
| U-10 | D-1 | Save button shows "Saving…" and is disabled while saving |
| U-11 | S-06, S-07 | One shared progress bar: same colours, "!" at 100% |
| U-12 | S-05 | Today's date instead of "Good morning" (sketch updated) |
| U-13 | S-14 | Each graph line labelled at its end: "Accuracy", "Time" |
| U-06 | S-04 | **Later** (D-39): add "Wrong number? WhatsApp us" when the sign-up pages get their detailed design |
| U-08 | S-12 | **Left out for now** (D-40): type is chosen with the mouse; it stays selected between questions |

## Checks

- Every screen in the sitemap has a wireframe or reuses one (S-02 reuses S-01, S-12 is a panel in S-11; S-15 to S-17 and D-3 added for competitions). ✅ (step gate 6)
- Each screen has **one main action**, placed in a predictable spot (top-right on owner pages, bottom on phone pages).
- Every list has an **empty state** that says what to do next, not just "No data".
