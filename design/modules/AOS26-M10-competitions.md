AOS26

# M10 · Competitions

> **Generated** from the step files on 2026-12-11. Hand-written parts: Purpose, API, Depends on, Notes.

## Purpose

Create competitions, follow registrations and fees, run the exam window automatically, mark and rank per level, release results when the owner decides, and print certificates in bulk (D-51).

**Used by:** Owner (website), academies (register + pay, Academy app later), students (exam, Student app later), system jobs

## User stories

| ID | User story | Persona | Priority | Why this priority |
|----|------------|---------|----------|-------------------|
| US-23 | As the owner, I want to create a competition (name, description, number of questions, exam window, time limit, seats, fee) so that academies can enter their students. | P-1 | Must | D-51; everything else in competitions starts here |
| US-24 | As the owner, I want a list of all competitions with status, seats and payments so that I see what's coming and what needs action. | P-1 | Must | Obsidian CT note: "competition datatable" |
| US-25 | As the owner, I want a competition page with its details and the registered students (filters + refresh) so that I can follow registrations and payments. | P-1 | Must | Obsidian CT note: "each competition page" |
| US-26 | As an academy owner, I want to register my students for a competition, pick a one-hour slot for each, and pay now or later (up to the moment the first slot opens) so that I can collect fees from parents first. | P-2 | Must | D-53. Screen is in the Academy app; rules live in the shared backend |
| US-27 | As the owner, I want paid students to get their exam details automatically, and unpaid registrations deleted when the first slot opens, so that only paid students can sit the exam. | P-1 | Must | D-53. How students enter is still open (D-52) |
| US-28 | As the owner, I want the exam to open and close by itself, be marked automatically and ranked per level, so that exam day needs no manual work. | P-1 | Must | Obsidian competition rules 3–6 |
| US-29 | As the owner, I want to choose when results are released (now or at a time I set) so that nobody sees marks or ranks before I decide. | P-1 | Must | Obsidian rule: results are never released automatically |
| US-30 | As the owner, I want to print certificates in bulk for the students I filter so that I don't make them one by one. | P-1 | Must | Obsidian CT note; placeholder layout D-55 |

## Acceptance criteria

#### US-23 / US-24 / US-25 Competitions (owner)
- Given I fill the form, when I press **Open registration**, then academies can see the competition and register students. **Save draft** keeps it hidden.
- Given the times are in the wrong order (exam closes before it opens, or opens in the past), when I save, then I see an error and nothing is saved.
- Exam opens and closes are **whole hours on one day** (e.g. 9:00 to 21:00). The system splits that into **one-hour slots** (12 slots); the owner can't edit single slots. The time limit can't be over 60 minutes. *(D-66)*
- A competition **always covers every level** (Pre-level to Level 8). I set **one number of questions** (default 100) and every level gets that many. *(D-59)*
- If any level has fewer questions in the bank than that number, **Open registration** is blocked and tells me which level is short. *(D-59)*
- Each paid student gets **their own paper**: the set number of questions drawn **at random** from the bank for their level. All papers are drawn and **copied** at once when registration closes (the first slot opens), like assessments (D-27/D-30). Competitions use the same bank as assessments. No preview or re-pick (D-57). *(D-68)*
- Once anyone has paid, the **fee can't change**; seats can't go below the number registered. The from/to hours **can't drop a slot a student is registered in**, paid or not; the academy moves them first *(D-82)*. If the exam day changes, paid families get the new day. Seats are a **total for the competition**, not per slot. *(agreed, D-58, D-66)*
- A registration uses the student's **current level** until registration closes (the first slot opens); at that moment the level is **locked** for the paper and the rank. *(D-60)*
- The academy or the owner can **withdraw an unpaid registration**; the seat frees up. Paid registrations can't be withdrawn (refunds, OQ-4). *(D-62)*
- The owner can **mark registrations as paid by hand** (cash, UPI, bank), the same as plan payments; they count as paid. *(D-61, ADR AOS26-0001)*
- Competitions sit **outside the plan**: an academy with an expired plan can still register, pay and withdraw. *(D-64)*
- A student with a **paid** registration whose results aren't out yet **can't be deleted**; deleting a student withdraws their **unpaid** registrations. *(D-65)*
- Only a **Draft** competition can be deleted. Once registration opens, it can't be cancelled in release 1. *(D-63)*
- The competition page shows seats used, paid, unpaid and money received, and a students table with a **Slot** column and filters (academy, level, slot, paid/unpaid) and a **Refresh** button. Clicking a student shows their paper, answers and ✓/✗ (owner only). *(D-69)*
- Competitions **don't count** against any academy limit (D-54).

#### US-26 / US-27 Registration, fees and exam details
- Only students **registered through an academy** can join; no direct student sign-up. *(Obsidian rule 1, D-12)*
- The academy picks a **slot** for each registration and can **move** it to another slot until registration closes; a paid family is told the new slot. *(D-66, D-82)*
- Seats are **first come, first served** when the academy registers. When seats are full, registration closes. *(Obsidian rule 2)*
- The fee is **per student**, set per competition. The academy can pay for many students in one Razorpay payment, at registration or later. *(D-53)*
- An unpaid registration **holds its seat** until the first slot opens. *(agreed, D-58)*
- Academies can pay **right up to the moment the first slot opens**; registration, payment, levels and papers all freeze then. *(D-56, D-67)*
- Given a registration is paid, then the student's exam details (competition, date, **their slot**, log in to the Student app) are sent to the email/WhatsApp the academy entered. *(How they enter, D-52, is still open.)*
- Given the first slot opens and a registration is still unpaid, then it is **deleted from the database** and the seat frees up. No message is sent to the academy. *(D-53, D-56)*

#### US-28 Exam day
- Each slot opens and closes **automatically**. A student can start **any time inside their own slot** and gets the full time limit, but **never past the slot's end** (start at 10:50 = 10 minutes). Missing the slot = **Absent**, no retake. *(D-66)*
- Each student gets **their own paper** for **their own level**. *(D-68)*
- The full paper loads **once** at the start. *(Obsidian rule 6)*
- The exam screen is like an online assessment: **one question at a time**, one answer box, and a **Save & next** button. Pressing it saves the answer and shows the next question. Nothing else on the screen. *(D-57)*
- Every answer is **saved to the server** as soon as it's given; the timer runs **on the server** and doesn't pause offline; the student can log in again and continue while time is left; when time ends, whatever is saved is **submitted automatically**. *(Obsidian rule 5)*
- Marking is automatic. Ranking is **per level**: higher marks first → same marks: less total time first → still equal: shared rank. Ranks are across **all slots**; "earlier submission" is **not** a tie-break, because it would favour early slots. *(Obsidian rule 4, changed by D-67)*

#### US-29 / US-30 Results and certificates
- Given the exam is closed, when I set a result time (or choose **Now**), then academies and students see marks and ranks **only from that time**. Before that, only I can see them.
- Releasing can't be undone, so the dialog asks to confirm with the number of students. *(D-56)*
- Given I filter the marked students (e.g. Level 2, marks ≥ 25), when I press **Print certificates**, then I get one PDF with a certificate per student: name, level, rank, competition name, date. *(D-55 placeholder)*

## Flows

### FL-10 · Create a competition (P-1, US-23, 24, D-51)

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

### FL-11 · Academy registers students and pays (P-2, US-26, 27, D-53)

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

### FL-12 · Exam day (System + P-3, US-28)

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

### FL-13 · Release results and print certificates (P-1, US-25, 29, 30)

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

## Screens (wireframes)

### S-15 · Competitions (US-24)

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

### S-16 · Create / edit competition (US-23)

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

### S-17 · Competition page (US-25, 29, 30)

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

#### D-3 · Release results (dialog)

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

## Data

| Entity | Key fields | Created by | Owned by | Lifecycle |
|--------|-----------|-----------|----------|-----------|
| **Competition** (R1, D-51) | name, ID, description, number of questions (same for every level, D-59), exam day + from/to whole hours (split into 1-hour slots, D-66), time limit (max 60 min), total seats, fee per student, result release time | Owner | Markitech | draft → **registration open** → **exam live** (registration and payment end here) → marked → **results released** |
| **Competition paper** (a **copy**, one per student, D-68) | registration, position, type, numbers, answer, copied from question ID | System (when the first slot opens) | Markitech | drawn at random from the bank for the student's level; fixed forever once copied (no re-pick, D-57) |
| **Registration** | competition, student, academy, **slot**, level (locked when the first slot opens), paid?, payment, registered at | Academy | Academy | unpaid → **paid**; unpaid when the first slot opens → **deleted** (D-53, D-56); slot can move until then (D-66) |
| **Competition attempt** | registration, started at, submitted at, score, time taken, rank in level | System (when the student starts) | Student | started → submitted / auto-submitted → marked |
| **Competition answer** | competition attempt, paper question, answer given, correct?, time | Student | Student | saved as soon as answered (Obsidian rule 5) |
| **Certificate** | competition attempt, made at, file (PDF) | Owner (bulk print) | Markitech | — (layout placeholder, D-55) |

## Permissions

✓ = allowed · 👁 = view only · own = only their own data · — = no access

| Entity / action | Public | Student | Academy | Owner | System |
|-----------------|--------|---------|---------|-------|--------|
| Competition: create/edit | — | — | — | ✓ | |
| Competition: view | — | own registered | open ones | ✓ | |
| Registration: create/pay | — | — | own students | 👁 all | ✓ (delete unpaid when the first slot opens) |
| Competition paper: view | — | only inside their own attempt | **—** (like D-46) | ✓ | |
| Competition attempt + answers: create | — | self, while the window is open | — | — | ✓ (auto-submit) |
| Competition results: view | — | self, after release | own students, after release | ✓ all, any time | |
| Competition results: release | — | — | — | ✓ | ✓ (at the owner's set time) |
| Certificates: print | — | — | — | ✓ | |

## API (Express, suggested)

| Method | Route / job | Does |
|--------|-------------|------|
| GET | `/api/owner/competitions?status=&search=` | List with seats, paid, status |
| POST | `/api/owner/competitions` | Create as draft |
| PUT | `/api/owner/competitions/:id` | Edit; rejects fee change after payments, seats below registered *(agreed, D-58)* |
| POST | `/api/owner/competitions/:id/open` | Check whole-hour times + at least the question count in **every** level (D-59), open registration |
| GET | `/api/owner/competitions/:id/registrations?academyId=&level=&slot=&paid=` | Students table with slot (S-17) |
| POST | `/api/owner/competitions/:id/registrations/mark-paid` | Mark chosen unpaid registrations paid by hand (D-61, ADR AOS26-0001) |
| DELETE | `/api/owner/competitions/:id/registrations/:regId` | Withdraw an unpaid registration (D-62) |
| GET | `/api/owner/competitions/:id/registrations/:regId/paper` | One student's paper, answers and ✓/✗ (D-69) |
| GET | `/api/owner/competitions/:id/results?level=&minMarks=` | Marks + rank in level |
| PUT | `/api/owner/competitions/:id/release` | `{ at: "now" \| "2026-12-22T18:00" }` (D-3) |
| POST | `/api/owner/competitions/:id/certificates` | Same filters as results; returns one PDF (D-55 layout) |
| POST | `/api/academy/competitions/:id/registrations` | Academy app: register students, each with a slot; seats (total) checked in **one transaction**; allowed with an expired plan (D-64) |
| PUT | `/api/academy/competitions/:id/registrations/:regId` | Academy app: move to another slot, until the first slot opens (D-66) |
| DELETE | `/api/academy/competitions/:id/registrations/:regId` | Academy app: withdraw an unpaid registration (D-62) |
| POST | `/api/academy/competitions/:id/pay` | Academy app: Razorpay order for chosen unpaid registrations |
| Hook | Razorpay webhook | Mark registrations paid, send exam details: competition, date, slot, log in to the Student app (D-52, D-66) |
| Job | every minute | First slot opens → close registration, delete unpaid (no message, D-56), lock levels, draw + copy one random paper per paid student (D-67, D-68) · each slot end → auto-submit that slot · last slot end → mark + rank per level across slots · release at set time |
| API | `/api/student/competitions/:id/...` | Student app: only inside their own slot; load their own paper once, one question at a time, save each answer on Save & next (D-57), server timer capped at the slot end (D-66), auto-submit |

## Depends on

M00 · M08 (questions to draw from) · M06 + Razorpay (fees) · M07 (sending exam details and messages). The Academy and Student app parts come later.

## Notes and open questions

- Students enter with their normal Student-app login (D-52). Open: cancelling + refunds (OQ-4).
- Every level needs at least the question count in the bank (D-59); the bank is assumed to hold ~1000 per level (D-68).
- Competitions never count against plan limits (D-54).
- **Load test** the exam API before the first big competition (Obsidian rule 6). Seats aren't per slot (D-66), so plan for **all** students choosing the same hour.
- Usability fixes U-14 to U-18 approved and drawn in the wireframes (D-58).
