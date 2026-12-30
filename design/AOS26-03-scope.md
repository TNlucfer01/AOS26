AOS26

# Step 3 — Scope (Markitech website, release 1)

> **Why this step:** We can't build everything at once. **MoSCoW** sorts features into **Must** (we'd delay launch without it), **Should** (important, but there's a workaround), **Could** (nice to have) and **Won't (this time)**. Writing the Won't list stops "just one more feature" creep.
>
> **Rewritten 2026-12-10** for the Obsidian plan (D-14). This file covers the **Markitech website** (D-15). Academy app and Student app scopes come when we design them.

**User story format:** "As a <persona>, I want <action> so that <outcome>." P-1 = Markitech owner, P-2 = Academy owner, P-3 = Student.

## Release plan (Markitech website)

| Release | Theme |
|---------|-------|
| **R1** | SaaS: sign-up and payment, academies and limits, money, question bank, all students **+ Competitions**: create, registration and fees, exam window, marking and ranking, release results, bulk certificates (D-51) |
| **R2** | Not planned yet (competitions moved into R1, D-51) |

## User stories, release 1

| ID | User story | Persona | Priority | Why this priority |
|----|------------|---------|----------|-------------------|
| US-01 | As the owner, I want to log in securely so that only I can control the platform. | P-1 | Must | Everything sits behind it |
| US-02 | As the owner, I want to see renewals pending (count + list) so that I know who to follow up with today. | P-1 | Must | Morning job #1 |
| US-03 | As the owner, I want to see money received this month so that I know how the business is doing. | P-1 | Must | Morning job #2 |
| US-04 | As the owner, I want to see the number of active academies so that I see growth at a glance. | P-1 | Must | Morning job #3 |
| US-05 | As an academy owner, I want to sign up, pick a package and add-ons, see the price and pay online so that I can start without waiting for Markitech. | P-2 | Must | D-20: the only way academies join |
| US-06 | As the owner, I want a list of academies with their limits as progress bars so that I spot who is near a limit. | P-1 | Must | Core SaaS control |
| US-07 | As the owner, I want an academy's detail page (name, logo, description, students, assessments so far, plan, payments) so that I can answer their questions. | P-1 | Must | Support |
| US-08 | As the owner, I want to create and edit packages and add-on packs (limits + price) so that academies have something to buy. | P-1 | Must | US-05 can't work without it |
| US-09 | As the owner, I want to change one academy's limits by hand, with a logged reason, so that I can handle deals and fix mistakes. | P-1 | Must | D-24 |
| US-11 | As the owner, I want the system to remind academies automatically (80%, 100%, expiry, grace period) by email + WhatsApp so that I never chase them by hand. | P-1 | Must | Core of the problem statement |
| US-12 | As the owner, I want to see all 9 levels with their question count so that I know which level needs more questions. | P-1 | Must | Tracks the 1000-per-level target |
| US-13 | As the owner, I want to add a question fast (type, numbers, answer, "save and add next") so that typing ~9,000 questions is realistic. | P-1 | Must | D-19, A-12 |
| US-14 | As the owner, I want to edit or delete a question so that I can fix typing mistakes. | P-1 | Must | Hand typing guarantees typos (D-23) |
| US-15 | As the owner, I want to search all students (name, roll no) and filter by academy and level so that I can find anyone quickly. | P-1 | Must | Your answer 5 |
| US-16 | As the owner, I want a view-only student portfolio (details, performance graph, marks table) so that I can help with support questions. | P-1 | Must | No edit/delete, by design |
| US-23 | As the owner, I want to create a competition (name, description, number of questions, exam window, time limit, seats, fee) so that academies can enter their students. | P-1 | Must | D-51; everything else in competitions starts here |
| US-24 | As the owner, I want a list of all competitions with status, seats and payments so that I see what's coming and what needs action. | P-1 | Must | Obsidian CT note: "competition datatable" |
| US-25 | As the owner, I want a competition page with its details and the registered students (filters + refresh) so that I can follow registrations and payments. | P-1 | Must | Obsidian CT note: "each competition page" |
| US-26 | As an academy owner, I want to register my students for a competition, pick a one-hour slot for each, and pay now or later (up to the moment the first slot opens) so that I can collect fees from parents first. | P-2 | Must | D-53. Screen is in the Academy app; rules live in the shared backend |
| US-27 | As the owner, I want paid students to get their exam details automatically, and unpaid registrations deleted when the first slot opens, so that only paid students can sit the exam. | P-1 | Must | D-53. How students enter is still open (D-52) |
| US-28 | As the owner, I want the exam to open and close by itself, be marked automatically and ranked per level, so that exam day needs no manual work. | P-1 | Must | Obsidian competition rules 3–6 |
| US-29 | As the owner, I want to choose when results are released (now or at a time I set) so that nobody sees marks or ranks before I decide. | P-1 | Must | Obsidian rule: results are never released automatically |
| US-30 | As the owner, I want to print certificates in bulk for the students I filter so that I don't make them one by one. | P-1 | Must | Obsidian CT note; placeholder layout D-55 |
| US-17 | As the owner, I want to search and filter questions inside a level so that I can find one to fix. | P-1 | Should | Workaround: scroll/sort |
| US-18 | As the owner, I want to reset my password by email so that I'm not locked out. | P-1 | Should | Workaround: reset in the database |
| US-19 | As the owner, I want to see a log of every limit change and reminder sent so that I can check what happened. | P-1 | Should | Data is stored anyway (US-09, US-11); the screen can wait |
| US-20 | As the owner, I want to export payments as CSV so that I can do accounts. | P-1 | Could | Nice for tax time |
| US-21 | As the owner, I want to import/export questions with Excel so that bulk entry is faster. | P-1 | Could | Notes say "future" |
| US-22 | As the owner, I want charts of academy growth over months. | P-1 | Could | Only 5–6 academies in year 1 |

**Count:** 23 Must, 3 Should, 3 Could. (US-10 manual payments removed, D-31; US-23 to US-30 added for competitions, D-51.) Most Musts are simple list/detail screens. The heavy ones are US-05 (payment), US-11 (reminders), US-13 (fast entry) and **US-28 (exam day: many students at once)**.

## Acceptance criteria (Must)

"Given <context>, when <action>, then <result>." These become test cases later.

### US-01 Login
- Given a wrong password, when I try 5 times, then login is paused for 15 minutes. *(agreed, D-27)*

### US-02 Renewals pending
- Given an academy's plan ends within 7 days, or has already expired, when I open the dashboard, then it appears in the list with days left (or "expired X days ago") and a WhatsApp/email button. *(D-26: no grace period)*

### US-03 Money this month
- Given Razorpay payments this calendar month, when I open the dashboard, then I see their total, and can click it to see each payment (academy, amount, date, what it was for). *(Razorpay only, D-31)*

### US-04 Active academies
- "Active" = plan paid and not expired. *(agreed, D-27; no grace period, D-26)*

### US-05 Academy sign-up and payment
- Given I'm a new academy, when I fill the sign-up form (academy name, owner name, phone, WhatsApp, email, address, logo, short description) and pick one of the **3 packages** plus optional add-ons, then I see the total price before paying. *(D-29)*
- Given Razorpay confirms the payment, then the academy account is created, its limits are set, and the login is sent by WhatsApp and email within 1 minute.
- Given the payment fails or I close the page, then no account is created and I can try again.

### US-06 Academies list
- Each row shows: name, package, students used/limit, assessments used/limit this month, days left. Bars turn amber at 80% and red at 100%.

### US-08 Packages
- There are exactly **3 packages**. Add-on packs give extra students or extra assessments. *(D-29)*
- Given a package is already bought by academies, when I change its price, then current academies keep their old price until renewal. *(agreed, D-27)*

### US-09 Limit override
- Given I change a limit, when I save, then a reason is required and the change is logged (who, when, old → new).

### US-11 Reminders
- Alerts at 80% and 100% of any limit, and renewal reminders before the plan ends (e.g. 7, 3 and 1 day before *(agreed, D-34)*). On the expiry date the account becomes **read-only at once**: no grace period (D-26). Data is never deleted.
- Each reminder is sent once per trigger (no duplicate messages).

### US-12 / US-13 / US-14 Question bank
- Given I'm adding questions for a level, when I press Enter on the answer, then the question saves and a new empty form appears with the same type selected.
- Given a question is used in an assessment that was already sent, when I edit it, then the sent assessment keeps the **old version**. *(agreed, D-27. Why: changing a question after students answered it would change their marks)*
- Given I delete a question, then it's removed from the bank and never picked for new assessments, but past results still show it exactly as the student saw it. *(D-30)*
- Which types each level can hold: **on hold** until the question bank part (D-28).

### US-15 / US-16 Students
- No edit or delete buttons anywhere on student screens for the owner.
- Search by name or roll no returns results across all academies.

### US-23 / US-24 / US-25 Competitions (owner)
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

### US-26 / US-27 Registration, fees and exam details
- Only students **registered through an academy** can join; no direct student sign-up. *(Obsidian rule 1, D-12)*
- The academy picks a **slot** for each registration and can **move** it to another slot until registration closes; a paid family is told the new slot. *(D-66, D-82)*
- Seats are **first come, first served** when the academy registers. When seats are full, registration closes. *(Obsidian rule 2)*
- The fee is **per student**, set per competition. The academy can pay for many students in one Razorpay payment, at registration or later. *(D-53)*
- An unpaid registration **holds its seat** until the first slot opens. *(agreed, D-58)*
- Academies can pay **right up to the moment the first slot opens**; registration, payment, levels and papers all freeze then. *(D-56, D-67)*
- Given a registration is paid, then the student's exam details (competition, date, **their slot**, log in to the Student app) are sent to the email/WhatsApp the academy entered. *(How they enter, D-52, is still open.)*
- Given the first slot opens and a registration is still unpaid, then it is **deleted from the database** and the seat frees up. No message is sent to the academy. *(D-53, D-56)*

### US-28 Exam day
- Each slot opens and closes **automatically**. A student can start **any time inside their own slot** and gets the full time limit, but **never past the slot's end** (start at 10:50 = 10 minutes). Missing the slot = **Absent**, no retake. *(D-66)*
- Each student gets **their own paper** for **their own level**. *(D-68)*
- The full paper loads **once** at the start. *(Obsidian rule 6)*
- The exam screen is like an online assessment: **one question at a time**, one answer box, and a **Save & next** button. Pressing it saves the answer and shows the next question. Nothing else on the screen. *(D-57)*
- Every answer is **saved to the server** as soon as it's given; the timer runs **on the server** and doesn't pause offline; the student can log in again and continue while time is left; when time ends, whatever is saved is **submitted automatically**. *(Obsidian rule 5)*
- Marking is automatic. Ranking is **per level**: higher marks first → same marks: less total time first → still equal: shared rank. Ranks are across **all slots**; "earlier submission" is **not** a tie-break, because it would favour early slots. *(Obsidian rule 4, changed by D-67)*

### US-29 / US-30 Results and certificates
- Given the exam is closed, when I set a result time (or choose **Now**), then academies and students see marks and ranks **only from that time**. Before that, only I can see them.
- Releasing can't be undone, so the dialog asks to confirm with the number of students. *(D-56)*
- Given I filter the marked students (e.g. Level 2, marks ≥ 25), when I press **Print certificates**, then I get one PDF with a certificate per student: name, level, rank, competition name, date. *(D-55 placeholder)*

## Won't in release 1

| Item | Reason |
|------|--------|
| Direct student sign-up for competitions | Only through academies (Obsidian rule 1, D-12) |
| Refunds or cancelling a competition | Not designed yet, see open question OQ-4 in step 9 |
| Manual (cash/bank) payments | Removed for now (D-31) |
| System check of typed answers | V1 keeps it simple: owner enters question + answer (D-37). Revisit in V2 (usability finding U-01) |
| Staff / team roles | One owner only (D-18) |
| Editing or deleting students from the website | View-only by design (your answer 5) |
| Questions generated by code | You chose typing by hand (D-19). Keep it as an idea for the parked "question leak" issue |
| AI marking of paper exams | Future idea in the SaaS note |
| Pricing amounts | Still parked, but **blocks US-05 and US-08** before launch |

## Depends on other apps

- Limits are **enforced by the shared backend** when the Academy app creates a student or assessment (SaaS rule 2–3). The website only sets and shows them.
- Upgrades and renewals happen **inside the Academy app** (M-AP note). They use the same Razorpay setup as US-05.
- **Competitions:** academies register and pay inside the **Academy app** (US-26); students take the exam in the **Student app** (US-28). The website creates competitions, watches them, releases results and prints certificates.
