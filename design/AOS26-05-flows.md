AOS26

# Step 5 — User flows (Markitech website, release 1)

> **Why this step:** A flow is the step-by-step path to finish one task. Drawing it shows missing steps, dead ends and error cases before any code exists. Each flow covers the **happy path** (everything goes right) plus **edge cases**: empty screens, wrong input, system failures, cancel/back and doing something twice.
>
> **How to read the diagrams:** `[box]` = a screen or a system action, `{diamond}` = a decision. They're written in **Mermaid**, which Obsidian and GitHub draw as pictures automatically.
>
> Items marked *(agreed, D-34)* were Lucy's suggestions; Aathi approved them all on 2026-12-11.

## Flow list

| ID | Flow | Who | Stories | Screens |
|----|------|-----|---------|---------|
| FL-01 | Academy signs up and pays | P-2 (new academy) | US-05 | S-03, S-04 |
| FL-02 | Owner logs in | P-1 | US-01, US-18 | S-01, S-02 |
| FL-03 | Morning check + send renewal reminder | P-1 | US-02, 03, 04 | S-05, S-07, S-09 |
| FL-04 | Change one academy's limits | P-1 | US-06, 07, 09 | S-06, S-07, D-1 |
| FL-05 | Edit packages and add-on packs | P-1 | US-08 | S-08, D-2 |
| FL-06 | Add questions fast | P-1 | US-12, 13 | S-10, S-11, S-12 |
| FL-07 | Fix or delete a question | P-1 | US-14, 17 | S-11, S-12 |
| FL-08 | Find a student | P-1 | US-15, 16 | S-13, S-14 |
| FL-09 | Automatic reminders (system) | System | US-11 | none (logged in S-07 History) |
| FL-10 | Create a competition | P-1 | US-23, 24 | S-15, S-16, S-17 |
| FL-11 | Academy registers students and pays | P-2 | US-26, 27 | Academy app (later); result on S-17 |
| FL-12 | Exam day | System + P-3 | US-28 | Student app (later); result on S-17 |
| FL-13 | Release results and print certificates | P-1 | US-25, 29, 30 | S-17, D-3 |

---

## FL-01 · Academy signs up and pays (P-2, US-05)

```mermaid
flowchart TD
  A[Start: academy opens the sign-up link] --> B[S-03 step 1: Academy details form]
  B --> C{All fields valid?}
  C -- No --> C1[Show error next to the field, keep what was typed] --> B
  C -- Yes --> D{Phone or email already registered?}
  D -- Yes --> D1[Already registered, log in instead + link to Academy app] --> Z1[End]
  D -- No --> E[S-03 step 2: pick 1 of 3 packages + optional add-ons]
  E --> F[Show total price]
  F --> G{Pay now?}
  G -- Back --> E
  G -- Pay --> H[Razorpay checkout]
  H --> I{Payment result}
  I -- Failed or closed --> I1[S-04 Payment didn't go through. No money taken. Try again] --> E
  I -- Success --> J[System: create academy, set limits, generate login]
  J --> K[System: send login by WhatsApp + email]
  K --> L[S-04 Success: login sent to your WhatsApp and email]
  L --> Z2[End: academy logs into the Academy app]
```

| Case | What the user sees | What happens next |
|------|--------------------|-------------------|
| Wrong input (bad phone, missing name) | Red message next to that field; nothing they typed is lost | They fix it and continue |
| Logo too big or wrong type | "Logo must be JPG or PNG, under 2 MB" *(agreed, D-34)* | They pick another file; logo is optional *(agreed, D-34)* |
| Duplicate phone/email (D-33) | "Already registered, log in instead" | Stops here: no payment taken |
| Payment fails / page closed | "Payment didn't go through. No money was taken." | Back to package step, choices kept |
| Paid, but the internet drops before S-04 shows | Nothing on screen | The account is still created, because Razorpay tells our server directly (a **webhook** = Razorpay calls our server in the background). The login still arrives by WhatsApp/email |
| WhatsApp send fails | Success page still shows | Email still goes. The system retries WhatsApp *(agreed, D-34: 3 tries)* |
| Clicks "Pay" twice | Second click does nothing while paying | Only one payment, one account |

---

## FL-02 · Owner logs in (P-1, US-01, US-18)

```mermaid
flowchart TD
  A[Start: S-01 Login] --> B{Correct email + password?}
  B -- Yes --> C[S-05 Dashboard or the page they were trying to open]
  B -- No --> D{5th wrong try?}
  D -- No --> D1[Wrong email or password] --> A
  D -- Yes --> D2[Too many tries. Try again in 15 minutes] --> A
  A --> E[Forgot password?]
  E --> F[S-02 enter email]
  F --> G[Reset link sent if the email exists]
  G --> H[Set new password] --> A
```

| Case | What the user sees | What happens next |
|------|--------------------|-------------------|
| Wrong password | "Wrong email or password" (doesn't say which, so attackers can't guess) | Try again |
| 5 wrong tries (D-27) | "Try again in 15 minutes" | Locked for 15 min |
| Session expired while working | Sent to S-01 | After login, returns to the same page |
| Reset link used twice or older than 1 hour *(agreed, D-34)* | "This link has expired" | Ask for a new one |

---

## FL-03 · Morning check + send renewal reminder (P-1, US-02, 03, 04, D-32)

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

---

## FL-04 · Change one academy's limits (P-1, US-06, 07, 09, D-24)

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

---

## FL-05 · Edit packages and add-on packs (P-1, US-08, D-22, D-29)

```mermaid
flowchart TD
  A[Start: S-08 Packages] --> B[See 3 packages + add-on packs]
  B --> C{Edit what?}
  C -- Package --> D[D-2: name, price, students, assessments per month, months]
  C -- Add-on --> E[D-2: name, price, extra students or extra assessments]
  C -- New add-on --> E
  D --> F{Valid?}
  E --> F
  F -- No --> F1[Show error] --> C
  F -- Yes --> G{Price changed and academies already on it?}
  G -- Yes --> G1[Note: 3 academies keep the old price until they renew] --> H[Save]
  G -- No --> H
  H --> I[Sign-up page shows the new values]
```

| Case | What the user sees | What happens next |
|------|--------------------|-------------------|
| Empty: first launch, no prices set | Packages show "Price not set", **sign-up page is closed** *(agreed, D-34)* | Owner must set prices before academies can join (pricing is still parked) |
| Try to add a 4th package | No "add package" button | Always exactly 3 (D-29) |
| Delete an add-on someone bought | "Hide from sign-up" instead of delete *(agreed, D-34)* | Academies that bought it keep it |

---

## FL-06 · Add questions fast (P-1, US-12, 13, D-19, D-23, D-28)

```mermaid
flowchart TD
  A[Start: S-10 Question bank, 9 levels + counts] --> B[Click a level]
  B --> C[S-11 Level questions]
  C --> D[Add question]
  D --> E[S-12: pick type, type numbers, type answer]
  E --> F[Press Enter]
  F --> G{Valid?}
  G -- No --> G1[Highlight the bad box, keep the rest] --> E
  G -- Yes --> H[Save. Count goes up. Empty form appears, same type selected, cursor in first box]
  H --> E
  E -- Done / Esc --> C
```

| Case | What the user sees | What happens next |
|------|--------------------|-------------------|
| Empty level | "No questions yet in Level 3. Add the first one" | Opens S-12 |
| Answer empty or not a number | Answer box turns red | Fix and press Enter |
| Same question already exists in this level | "This looks like question #212, save anyway?" *(agreed, D-34)* | Avoids typing the same sum twice |
| Internet drops while saving | "Not saved, check connection". Form keeps the input | Press Enter again |
| Reaches 1000 in a level | Small "1000 ✓" badge on S-10 | Can keep adding |

**Speed details (because of ~9,000 questions, A-12):** keyboard only, Tab moves between boxes, Enter saves, the type stays selected, and a "Saved ✓ (#213)" note shows for 2 seconds.

---

## FL-07 · Fix or delete a question (P-1, US-14, 17, D-27, D-30)

```mermaid
flowchart TD
  A[Start: S-11 Level questions] --> B[Search or scroll]
  B --> C{Found?}
  C -- No --> C1[No questions match '345'] --> B
  C -- Yes --> D{Edit or delete?}
  D -- Edit --> E[S-12 with the question filled in] --> F[Save] --> G[Updated ✓. Already sent assessments keep the old version]
  D -- Delete --> H[Confirm: Delete this question? Past results still show it] --> I{Confirm?}
  I -- No --> A
  I -- Yes --> J[Removed from bank. Count goes down] --> A
```

| Case | What the user sees | What happens next |
|------|--------------------|-------------------|
| Edit a question used in sent tests | "Saved. Past results keep the old version" (D-27) | New tests use the new version |
| Delete | Confirm dialog (it can't be undone) | Gone from the bank; past results keep their copy (D-30) |
| Delete or move a question an open competition needs | "L3 would have 99 questions, and Spring Cup needs 100." *(D-79)* | Nothing changes. Add a question to that level first, or lower the competition's count |

---

## FL-08 · Find a student (P-1, US-15, 16)

```mermaid
flowchart TD
  A[Start: S-13 Students] --> B[Type name or roll no, and/or filter academy + level]
  B --> C{Any results?}
  C -- No --> C1[No students match. Clear filters] --> B
  C -- Yes --> D[Table: name, roll no, academy, level, last test]
  D --> E[Click a student]
  E --> F[S-14 Portfolio, view-only: details, graph, marks table]
  F --> G[Click academy name] --> H[S-07 Academy detail]
```

| Case | What the user sees | What happens next |
|------|--------------------|-------------------|
| Empty: no students in the system yet | "No students yet. They appear when academies add them" | — |
| Student has no tests yet | Graph area: "No tests yet" (not an empty chart) | — |
| Student moved academy | Two separate records (Obsidian rule) | Each shows its own academy |
| Owner looks for edit/delete | No such buttons (view-only by design) | — |

---

## FL-09 · Automatic reminders (system, US-11, D-26)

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

---

## FL-10 · Create a competition (P-1, US-23, 24, D-51)

```mermaid
flowchart TD
  A[Start: S-15 Competitions] --> B[New competition]
  B --> C[S-16 form: name, description, number of questions - default 100 - same for every level, exam day + from/to on whole hours - split into 1-hour slots, time limit max 60 min, total seats, fee]
  C --> D{Action}
  D -- Save draft --> E[Saved as Draft. Hidden from academies] --> A
  D -- Open registration --> F{All valid and times in order?}
  F -- No --> F1[Error next to the field, input kept] --> C
  F -- Yes --> G{Enough questions in the bank for every chosen level?}
  G -- No --> G1[L8 has only 12 questions, you asked for 100. Lower the count or add questions] --> C
  G -- Yes --> I[Status: Registration open. Academies see it in the Academy app]
  I --> J[S-17 Competition page]
```

| Case | What the user sees | What happens next |
|------|--------------------|-------------------|
| Exam closes before it opens, or opens in the past | "Exam must close after it opens" | Can't save |
| Not enough questions in any level | Message with the level and the numbers (every level is always included, D-59) | Lower the count or add questions first |
| Raise the count while registration is open | Same message if any level is short *(D-79)* | Lower the count or add questions first |
| New hours would drop a slot students are registered in | "1 student is registered in 11:00–12:00. Keep that slot, or ask the academy to move them first." *(D-82)* | Owner keeps the hours, or the academy moves the students |
| Edit after someone paid | Fee box is locked: "Fee can't change after payments" *(agreed, D-58)* | Other fields still editable until the exam opens |
| Change the fee to ₹0 with unpaid entries | The entries show as Paid *(#206)* | Each family gets the exam details once. The fee is locked from then on |
| Lower seats below registered | "140 students are already registered" *(agreed, D-58)* | Can't save that number |

---

## FL-11 · Academy registers students and pays (P-2, US-26, 27, D-53)

The screens are in the **Academy app** (designed later). This flow fixes the **rules** the shared backend must follow; the owner sees the result on S-17.

```mermaid
flowchart TD
  A[Start: academy sees an open competition] --> B[Pick students]
  B --> B2[Pick a slot for each student]
  B2 --> C{Seats left for all of them?}
  C -- No --> C1[Only 5 seats left. Pick 5 or fewer] --> B
  C -- Yes --> D[Registered. Seats held]
  D --> E{Pay now?}
  E -- Yes --> F[Razorpay: fee × number of students]
  E -- Later --> G[Status: Unpaid. Pay any time before the first slot opens]
  G --> F
  F --> H{Payment result}
  H -- Failed --> G
  H -- Success --> I[Status: Paid. Exam details sent to each student]
  G --> J{Exam opened and still unpaid?}
  J -- Yes --> K[Registration deleted. Seat freed. No message sent]
```

| Case | What the user sees | What happens next |
|------|--------------------|-------------------|
| Seats full | "Registration closed: all seats taken" | No more registrations |
| Two academies take the last seat at the same moment | The first save wins; the second sees "Only 0 seats left" | The backend checks seats inside one database transaction |
| Student already registered | Student greyed out: "Already registered" | No double registration |
| Payment fails | "Payment didn't go through. No money taken" | Stays Unpaid; can try again until the first slot opens |
| Wants a different hour | Move the registration to another slot | Allowed until the first slot opens (D-66) |
| Paid, internet drops | Nothing on screen | Webhook still marks them Paid (same as FL-01) |
| Still unpaid when the first slot opens | Nothing (no message, D-56) | Registrations deleted (D-53) |
| Pays a minute before the exam | Paid at once | Exam details sent straight away, so they can still join |
| Free competition (fee ₹0) | No payment step | Paid at once *(agreed, D-58)* |

---

## FL-12 · Exam day (System + P-3, US-28)

The exam itself happens in the **Student app**. How the student gets in is open (D-52).

```mermaid
flowchart TD
  A[First slot opens] --> A2[Registration closes. Unpaid deleted. Levels locked. One random paper drawn + copied per paid student]
  A2 --> B[Status: Exam live]
  B --> C[Student logs in with the Student-app login]
  C --> D{Inside their own slot and time left?}
  D -- No --> D1[Not your slot / your time is over]
  D -- Yes --> E[Their own paper loads once. Time = time limit or until slot end, whichever is first]
  E --> F[One question + answer box → Save & next → saved to server at once]
  F --> G{Time left on the server timer?}
  G -- Yes --> F
  G -- No --> H[Auto-submit what is saved]
  F --> I[Student submits] --> J[Marked]
  H --> J
  B --> K[Each slot end reached] --> L[Auto-submit everyone still inside that slot]
  L --> K2[Last slot ends] --> M[Rank per level across all slots: marks, then time taken, then shared]
  M --> N[Status: Marked. Only the owner sees results]
```

| Case | What happens |
|------|--------------|
| Internet drops mid-exam | Saved answers stay; the server timer keeps running; log in again and continue while time is left |
| Phone dies, back after the time ended | Whatever was saved is submitted |
| Paid student never starts | Shown as "Absent" on S-17; no rank *(agreed, D-58)* |
| Many students at once | Paper loads once at the start; load test before the first big competition (Obsidian rule 6) |
| A paper comes out short anyway | That student is marked out of the questions they got. S-17 warns: "1 paper has fewer than 100 questions" *(D-79)* |

---

## FL-13 · Release results and print certificates (P-1, US-25, 29, 30)

```mermaid
flowchart TD
  A[Start: S-17 Competition page, status Marked] --> B[Check marks and ranks, filter by level and marks]
  B --> C{Action}
  C -- Release results --> D[D-3: Now, or at a set time]
  D --> E[Confirm: release results for 180 students? Can't be undone]
  E -- Yes --> F{Now?}
  F -- Yes --> G[Results released. Academies + students see marks and ranks]
  F -- Later --> H[Status: Results at 22 Dec 18:00] --> G
  E -- No --> B
  C -- Print certificates --> I[One PDF, one certificate per filtered student]
```

| Case | What the user sees | What happens next |
|------|--------------------|-------------------|
| No result time set | Status "Marked · results not released" | Nobody but the owner sees results |
| Change a set time before it arrives | D-3 opens with the time filled in | Can change or release now |
| Print with no filter | "Print certificates (180)" uses everyone shown | One PDF |
| No students marked (nobody sat) | Print button disabled: "No results to print" | — |

---

## New things this step found

| Found | Action |
|-------|--------|
| Sign-up must stay closed until package prices are set | Pricing is a hard blocker for launch (FL-05) |
| Razorpay **webhook** is needed, not just the success page | Note for the build plan (FL-01) |
| Owner needs to share the sign-up link | Add a "Copy sign-up link" button on the Dashboard (S-05) |
| Duplicate-question warning | Proposed for S-12 |
| Competition levels need **enough questions in the bank** before registration opens | Check in FL-10; another reason to fill the bank early |
| Seat booking must be **one database transaction** | Two academies can't both get the last seat (FL-11) |
| Paid students who never start need a state | "Absent" on S-17 (FL-12, agreed D-58) |
