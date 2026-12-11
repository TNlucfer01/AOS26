AOS26

# M10 · Competitions

> **Generated** from the step files on 2026-12-11. Hand-written parts: Purpose, API, Depends on, Notes.

## Purpose

Create competitions, follow registrations and fees, run the exam window automatically, mark and rank per level, release results when the owner decides, and print certificates in bulk (D-51).

**Used by:** Owner (website), academies (register + pay, Academy app later), students (exam, Student app later), system jobs

## User stories

| ID | User story | Persona | Priority | Why this priority |
|----|------------|---------|----------|-------------------|
| US-23 | As the owner, I want to create a competition (name, description, levels and questions per level, exam window, time limit, seats, fee) so that academies can enter their students. | P-1 | Must | D-51; everything else in competitions starts here |
| US-24 | As the owner, I want a list of all competitions with status, seats and payments so that I see what's coming and what needs action. | P-1 | Must | Obsidian CT note: "competition datatable" |
| US-25 | As the owner, I want a competition page with its details and the registered students (filters + refresh) so that I can follow registrations and payments. | P-1 | Must | Obsidian CT note: "each competition page" |
| US-26 | As an academy owner, I want to register my students for a competition and pay now or later (up to the moment the exam opens) so that I can collect fees from parents first. | P-2 | Must | D-53. Screen is in the Academy app; rules live in the shared backend |
| US-27 | As the owner, I want paid students to get their exam details automatically, and unpaid registrations deleted when the exam opens, so that only paid students can sit the exam. | P-1 | Must | D-53. How students enter is still open (D-52) |
| US-28 | As the owner, I want the exam to open and close by itself, be marked automatically and ranked per level, so that exam day needs no manual work. | P-1 | Must | Obsidian competition rules 3–6 |
| US-29 | As the owner, I want to choose when results are released (now or at a time I set) so that nobody sees marks or ranks before I decide. | P-1 | Must | Obsidian rule: results are never released automatically |
| US-30 | As the owner, I want to print certificates in bulk for the students I filter so that I don't make them one by one. | P-1 | Must | Obsidian CT note; placeholder layout D-55 |

## Acceptance criteria

#### US-23 / US-24 / US-25 Competitions (owner)
- Given I fill the form, when I press **Open registration**, then academies can see the competition and register students. **Save draft** keeps it hidden.
- Given the times are in the wrong order (exam closes before it opens, or opens in the past), when I save, then I see an error and nothing is saved.
- One competition can have **many levels**; I choose how many questions each level gets. *(Obsidian rule 3)*
- When registration opens, the system **picks the questions** for each level from the bank and **copies** them into the competition (like assessments, D-27/D-30). No preview or re-pick (D-57).
- Once anyone has paid, the **fee can't change**; seats can't go below the number registered; a level can't be removed if students are registered for it. *(agreed, D-58)*
- The competition page shows seats used, paid, unpaid and money received, and a students table with filters (academy, level, paid/unpaid) and a **Refresh** button.
- Competitions **don't count** against any academy limit (D-54).

#### US-26 / US-27 Registration, fees and exam details
- Only students **registered through an academy** can join; no direct student sign-up. *(Obsidian rule 1, D-12)*
- Seats are **first come, first served** when the academy registers. When seats are full, registration closes. *(Obsidian rule 2)*
- The fee is **per student**, set per competition. The academy can pay for many students in one Razorpay payment, at registration or later. *(D-53)*
- An unpaid registration **holds its seat** until the exam opens. *(agreed, D-58)*
- Academies can pay **right up to the moment the exam opens**; there is no separate pay-by date. *(D-56)*
- Given a registration is paid, then the student's exam details are sent to the email/WhatsApp the academy entered. *(How they enter, D-52, is still open.)*
- Given the exam opens and a registration is still unpaid, then it is **deleted from the database** and the seat frees up. No message is sent to the academy. *(D-53, D-56)*

#### US-28 Exam day
- The exam window opens and closes **automatically** at the set times.
- Each student gets the paper for **their own level**. *(Obsidian rule 3)*
- The full paper loads **once** at the start. *(Obsidian rule 6)*
- The exam screen is like an online assessment: **one question at a time**, one answer box, and a **Save & next** button. Pressing it saves the answer and shows the next question. Nothing else on the screen. *(D-57)*
- Every answer is **saved to the server** as soon as it's given; the timer runs **on the server** and doesn't pause offline; the student can log in again and continue while time is left; when time ends, whatever is saved is **submitted automatically**. *(Obsidian rule 5)*
- Marking is automatic. Ranking is **per level**: higher marks first → same marks: less total time first → still equal: earlier submission first → still equal: shared rank. *(Obsidian rule 4)*

#### US-29 / US-30 Results and certificates
- Given the exam is closed, when I set a result time (or choose **Now**), then academies and students see marks and ranks **only from that time**. Before that, only I can see them.
- Releasing can't be undone, so the dialog asks to confirm with the number of students. *(D-56)*
- Given I filter the marked students (e.g. Level 2, marks ≥ 25), when I press **Print certificates**, then I get one PDF with a certificate per student: name, level, rank, competition name, date. *(D-55 placeholder)*

## Flows

### FL-10 · Create a competition (P-1, US-23, 24, D-51)

```mermaid
flowchart TD
  A[Start: S-15 Competitions] --> B[New competition]
  B --> C[S-16 form: name, description, levels + questions per level, exam opens/closes, time limit, seats, fee]
  C --> D{Action}
  D -- Save draft --> E[Saved as Draft. Hidden from academies] --> A
  D -- Open registration --> F{All valid and times in order?}
  F -- No --> F1[Error next to the field, input kept] --> C
  F -- Yes --> G{Enough questions in the bank for every chosen level?}
  G -- No --> G1[Level 6 has 12 questions, you asked for 30. Lower the count or add questions] --> C
  G -- Yes --> H[System picks + copies the paper for each level]
  H --> I[Status: Registration open. Academies see it in the Academy app]
  I --> J[S-17 Competition page]
```

| Case | What the user sees | What happens next |
|------|--------------------|-------------------|
| Exam closes before it opens, or opens in the past | "Exam must close after it opens" | Can't save |
| Not enough questions in a level | Message with the level and the numbers | Lower the count or add questions first |
| Edit after someone paid | Fee box is locked: "Fee can't change after payments" *(agreed, D-58)* | Other fields still editable until the exam opens |
| Lower seats below registered | "140 students are already registered" *(agreed, D-58)* | Can't save that number |

### FL-11 · Academy registers students and pays (P-2, US-26, 27, D-53)

The screens are in the **Academy app** (designed later). This flow fixes the **rules** the shared backend must follow; the owner sees the result on S-17.

```mermaid
flowchart TD
  A[Start: academy sees an open competition] --> B[Pick students]
  B --> C{Seats left for all of them?}
  C -- No --> C1[Only 5 seats left. Pick 5 or fewer] --> B
  C -- Yes --> D[Registered. Seats held]
  D --> E{Pay now?}
  E -- Yes --> F[Razorpay: fee × number of students]
  E -- Later --> G[Status: Unpaid. Pay any time before the exam opens]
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
| Payment fails | "Payment didn't go through. No money taken" | Stays Unpaid; can try again until the exam opens |
| Paid, internet drops | Nothing on screen | Webhook still marks them Paid (same as FL-01) |
| Still unpaid when the exam opens | Nothing (no message, D-56) | Registrations deleted (D-53) |
| Pays a minute before the exam | Paid at once | Exam details sent straight away, so they can still join |
| Free competition (fee ₹0) | No payment step | Paid at once *(agreed, D-58)* |

### FL-12 · Exam day (System + P-3, US-28)

The exam itself happens in the **Student app**. How the student gets in is open (D-52).

```mermaid
flowchart TD
  A[Exam opens time reached] --> B[Status: Exam live]
  B --> C[Student logs in with exam details]
  C --> D{Window open and time left?}
  D -- No --> D1[Exam closed / your time is over]
  D -- Yes --> E[Full paper for their level loads once]
  E --> F[One question + answer box → Save & next → saved to server at once]
  F --> G{Time left on the server timer?}
  G -- Yes --> F
  G -- No --> H[Auto-submit what is saved]
  F --> I[Student submits] --> J[Marked]
  H --> J
  B --> K[Exam closes time reached] --> L[Auto-submit everyone still inside]
  L --> M[Rank per level: marks, then time, then submit time, then shared]
  M --> N[Status: Marked. Only the owner sees results]
```

| Case | What happens |
|------|--------------|
| Internet drops mid-exam | Saved answers stay; the server timer keeps running; log in again and continue while time is left |
| Phone dies, back after the time ended | Whatever was saved is submitted |
| Paid student never starts | Shown as "Absent" on S-17; no rank *(agreed, D-58)* |
| Many students at once | Paper loads once at the start; load test before the first big competition (Obsidian rule 6) |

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
|                |  Levels and number of questions                     |
|                |  [x] L0 [ 30]  [x] L1 [ 30]  [x] L2 [ 30]  [ ] L3   |
|                |  [ ] L4        [ ] L5        [ ] L6        [ ] L7 [ ] L8 |
|                |                                                     |
|                |  Exam opens   [ 20 Dec 2026 ] [ 10:00 ]             |
|                |  Exam closes  [ 20 Dec 2026 ] [ 12:00 ]             |
|                |  Time limit   [ 15 ] minutes per student            |
|                |  Seats        [ 200 ]                               |
|                |  Fee          ₹ [ 150 ] per student                 |
|                |                                                     |
|                |  Registration + payment until 20 Dec 10:00 → Exam   |
|                |  20 Dec 10:00–12:00 → Results: you decide later     |
|                |                                                     |
|                |              [ Save draft ]  [ Open registration ]  |
+----------------+-----------------------------------------------------+
```

| State | What shows |
|-------|-----------|
| Wrong time order | Red message under the bad time; buttons still visible, save blocked |
| Not enough questions | Under the level: "Only 12 questions in L6" |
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
|                |  Exam 20 Dec 10:00–12:00 · 15 min · L0–L2 · ₹150    |
|                |  Pay until the exam opens · Results: not set        |
|                |                                                     |
|                |  +---------+ +---------+ +---------+ +-----------+  |
|                |  | SEATS   | | PAID    | | UNPAID  | | RECEIVED  |  |
|                |  | 140/200 | |   96    | |   44    | | ₹ 14,400  |  |
|                |  +---------+ +---------+ +---------+ +-----------+  |
|                |                                                     |
|                |  Students  [ Search... ] Academy[All v] Level[All v] |
|                |            Paid[All v]        Updated 10:42 [↻ Refresh] |
|                |  Name      Roll no  Academy      Level  Payment      |
|                |  ---------------------------------------------------|
|                |  Asha K.   AB10042  Sri Abacus   L2     ✓ Paid       |
|                |  Ravi M.   AB10107  Kids Math    L1     ○ Unpaid     |
+----------------+-----------------------------------------------------+
```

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
| Exam live | Status "Exam live · 12 still inside"; Edit hidden |
| Results time set | Status "Results out on 22 Dec 18:00" + `[Change]` |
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
| **Competition** (R1, D-51) | name, ID, description, levels + questions per level, exam opens, exam closes, time limit, seats, fee per student, result release time | Owner | Markitech | draft → **registration open** → **exam live** (registration and payment end here) → marked → **results released** |
| **Competition paper** (a **copy**) | competition, level, position, type, numbers, answer, copied from question ID | System (when registration opens) | Markitech | fixed forever once copied (no re-pick, D-57) |
| **Registration** | competition, student, academy, paid?, payment, registered at, exam access (D-52, open) | Academy | Academy | unpaid → **paid**; unpaid when the exam opens → **deleted** (D-53, D-56) |
| **Competition attempt** | registration, started at, submitted at, score, time taken, rank in level | System (when the student starts) | Student | started → submitted / auto-submitted → marked |
| **Competition answer** | competition attempt, paper question, answer given, correct?, time | Student | Student | saved as soon as answered (Obsidian rule 5) |
| **Certificate** | competition attempt, made at, file (PDF) | Owner (bulk print) | Markitech | — (layout placeholder, D-55) |

## Permissions

✓ = allowed · 👁 = view only · own = only their own data · — = no access

| Entity / action | Public | Student | Academy | Owner | System |
|-----------------|--------|---------|---------|-------|--------|
| Competition: create/edit | — | — | — | ✓ | |
| Competition: view | — | own registered | open ones | ✓ | |
| Registration: create/pay | — | — | own students | 👁 all | ✓ (delete unpaid when the exam opens) |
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
| POST | `/api/owner/competitions/:id/open` | Check times + enough questions, copy the paper per level, open registration |
| GET | `/api/owner/competitions/:id/registrations?academyId=&level=&paid=` | Students table (S-17) |
| GET | `/api/owner/competitions/:id/results?level=&minMarks=` | Marks + rank in level |
| PUT | `/api/owner/competitions/:id/release` | `{ at: "now" \| "2026-12-22T18:00" }` (D-3) |
| POST | `/api/owner/competitions/:id/certificates` | Same filters as results; returns one PDF (D-55 layout) |
| POST | `/api/academy/competitions/:id/registrations` | Academy app: register students; seats checked in **one transaction** |
| POST | `/api/academy/competitions/:id/pay` | Academy app: Razorpay order for chosen unpaid registrations |
| Hook | Razorpay webhook | Mark registrations paid, send exam details (method open, D-52) |
| Job | every minute | Exam opens → close registration + delete unpaid (no message, D-56) · exam close time · release at set time |
| API | `/api/student/competitions/:id/...` | Student app: load paper once, show one question at a time, save each answer on Save & next (D-57), server timer, auto-submit |

## Depends on

M00 · M08 (questions to copy) · M06 + Razorpay (fees) · M07 (sending exam details and messages). The Academy and Student app parts come later.

## Notes and open questions

- Open: how students enter the exam (D-52, OQ-5); cancelling + refunds (OQ-4).
- Competitions never count against plan limits (D-54).
- **Load test** the exam API before the first big competition (Obsidian rule 6).
- Usability fixes U-14 to U-18 approved and drawn in the wireframes (D-58).
