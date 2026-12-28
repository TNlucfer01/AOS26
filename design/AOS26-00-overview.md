AOS26

# Abacus Online — Design Overview

**Idea:** An online test system for an abacus academy. One admin creates tests from a question bank, students take them on a mobile phone, marking is automatic, and the admin promotes students through levels 0–8.

**Source:** ~~`AOS26-requirement.md`~~ → now the **Obsidian master plan** (`Documents/Obsidian/MT-AB-Master.md` and its linked notes), decision D-14.
**Current step:** All 10 steps drafted for the Markitech website, **including competitions** (D-51) with all competition rules agreed (D-56 to D-58). Next: the supervisor review (step 10), then design the Academy app. Still open: OQ-4 (refunds); OQ-5 was closed by D-52.
**Modules:** feature-by-feature view in [modules/AOS26-modules-index.md](modules/AOS26-modules-index.md) (generated from the step files; edit the step files, then regenerate).
**Waiting on the supervisor:** logo + brand colours, fonts, package prices, OQ-2 (delete vs archive). for the **Markitech admin website** (D-15). Steps 1–4 were rewritten on 2026-12-10/11.

> **Change log (2026-12-11):** Competitions moved into release 1 (D-51). Added US-23 to US-30 (step 3), S-15 to S-17 + D-3 (steps 4, 6), FL-10 to FL-13 (step 5), U-14 to U-18 (step 7), status badges (step 8), 6 entities + OQ-4/OQ-5 (step 9), T8–T9 (step 10) and module M10.
>
> **Change log (2026-12-10):** Steps 1–4 were built from `AOS26-requirement.md` (one academy, one web app). The Obsidian plan is bigger: a multi-academy SaaS with 3 apps (Markitech website, Academy Flutter app, Student Flutter app), one shared backend, and competitions. D-1 to D-13 below must be re-checked against it.

## Steps

| # | Step | File | Status |
|---|------|------|--------|
| 1 | Problem | [AOS26-01-problem.md](AOS26-01-problem.md) | ✅ Rewritten for Obsidian plan, sentence agreed (provisional) |
| 2 | Users and personas | [AOS26-02-users-and-personas.md](AOS26-02-users-and-personas.md) | ✅ Rewritten: P-1 Markitech owner, P-2 Academy owner, P-3 Student (provisional) |
| 3 | Scope (versions) | [AOS26-03-scope.md](AOS26-03-scope.md) | ✅ Rewritten for Markitech website R1: 23 Must / 3 Should / 3 Could (incl. 8 competition stories) |
| 4 | Sitemap (pages) | [AOS26-04-sitemap.md](AOS26-04-sitemap.md) | ✅ Rewritten: 17 screens + 3 dialogs, all Must stories have a home |
| 5 | User flows | [AOS26-05-flows.md](AOS26-05-flows.md) | ✅ 13 flows with edge cases (FL-10 to FL-13 = competitions) |
| 6 | Wireframes | [AOS26-06-wireframes.md](AOS26-06-wireframes.md) | ✅ ASCII wireframes for all 17 screens + 3 dialogs |
| 7 | Usability review | [AOS26-07-usability-review.md](AOS26-07-usability-review.md) | ✅ 18 findings (1 blocker, 3 major). Fixes approved |
| 8 | Visual guide | [AOS26-08-visual-guide.md](AOS26-08-visual-guide.md) | 🟡 Draft with placeholder brand colour; waiting for logo/colours (supervisor) and fonts. Decisions D-41 to D-45 are in that file |
| 9 | Data and roles | [AOS26-09-data-and-roles.md](AOS26-09-data-and-roles.md) | ✅ 22 entities, 5 roles, permission table. Open: OQ-2, OQ-4 |
| 10 | Test plan | [AOS26-10-test-plan.md](AOS26-10-test-plan.md) | ✅ Plan ready: design review with the supervisor (9 tasks). Results to fill in after the session |

## Decisions made (2026-12-10)

| ID | Decision |
|----|----------|
| D-1 | Students are 4–12 years old and take tests on a **mobile phone**. |
| D-2 | Getting into a test needs **both** a unique test link **and** a username + password. |
| D-3 | ~~Question bank import uses Excel.~~ Outdated: questions are typed by hand (D-19); Excel import is a "Could" (US-21). |
| D-4 | Questions are **plain sums with number answers** only. Flash anzan is not implemented  |
| D-5 | Speed = **time taken for the whole test**. |
| D-6 | ~~Promotion: the system suggests, the admin promotes.~~ **Replaced (2026-12-11): there are no promotion rules at all.** The academy looks at each student's results on the **Promote** tab and decides who moves up. The system never suggests or decides. |
| D-7 | A certificate is **made automatically** after a promotion. *(Details, e.g. what it shows, to be discussed when we design certificates.)* |
| D-8 | One parent login per student. A parent with 2 children has 2 logins. |
| D-9 | Start fresh: no old paper records are moved into the system. |
| D-10 | Anti-cheating means: detect tab or app switching. "Cheating" = using AI or a calculator on another phone. for now we need to hold this                 |
| D-11 | Flow 3 ("student portfolio page") belongs to the **admin**.    |
| D-12 | **Only the academy registers students.** Students and parents never sign up themselves. Each academy creates its own students in the system, and that creates the student login (also used by the parent, D-17). Updated 2026-12-11. |
| D-13 | Version 1 = admin workflow + student test. Version 2 = parent view. Version 3 = batches. *(to re-check after D-14)* |
| D-14 | The **Obsidian master plan** is the real product. Steps 1–4 get reworked to match it. |
| D-15 | Design the **Markitech admin website** first. Then the Academy app, then the Student app. |
| D-16 | No real user conversations for now. It's Markitech's own idea, so Aathi answers as the expert. Every answer is an assumption until step 10 testing. |
| D-17 | Parents see progress by **using their child's student login**. No separate parent login or app. Replaces D-8 and the V2 parent view. |
| D-18 | The Markitech website has **one user: the owner/admin**. No staff roles inside Markitech. |
| D-19 | Questions are **typed in by hand** on the website (target ~1000 per level × 9 levels). Risk: slow, so the add-question screen must be very fast to use (keyboard-first, "save and add next"). **Risk accepted (2026-12-11): typing by hand is temporary.** |
| D-20 | Academies **self-register and pay online** in version 1. This makes pricing (parked) and a payment gateway **blockers** for release 1. |
| D-21 | ~~Website release 1 = SaaS first; competitions come in release 2.~~ **Replaced by D-51.** |
| D-22 | Plans = **fixed packages + add-on packs** on top. |
| D-23 | When adding a question, the **owner types the answer** too. |
| D-24 | The owner **can change one academy's limits by hand**. Every change is logged. |
| D-25 | ~~"Money this month" = Razorpay payments + manual entries.~~ Replaced by D-31. |
| D-26 | **No grace period.** When a plan expires, the account becomes read-only at once. This replaces the 7-day grace rule in the Obsidian SaaS note (rule 7). "Renewals pending" = plans ending within the next 7 days, plus plans already expired. |
| D-27 | Agreed (2026-12-11): 5 wrong passwords pause login for 15 min; active = paid and not expired; package price changes apply to current academies only at renewal; editing a question never changes assessments already sent. |
| D-28 | ~~Any question type can be used at any level.~~ **On hold (2026-12-11):** which types are allowed at which level will be decided when we design the question bank part. |
| D-31 | ~~**No manual payments for now.** "Money this month" and Payments = Razorpay only. Replaces D-25.~~ **Replaced by [ADR AOS26-0001](../docs/adr/AOS26-0001-allow-manual-payments.md)** (manual payments allowed). |
| D-32 | (Changed by D-88: Remind sends an email and a Phone alert.) The WhatsApp button on "Renewals pending" **sends a ready-made reminder through the WhatsApp API in one click**, and it's logged in the academy's History tab. |
| D-33 | **Duplicate sign-up is blocked.** If the phone or email is already registered: "Already registered, log in instead." One academy per phone/email. |
| D-34 | All "(proposed)" rules in step 5 agreed (2026-12-11): logo optional JPG/PNG under 2 MB; WhatsApp retried 3 times then marked failed; reset link expires in 1 hour; reminder button shows "Sent today" but stays clickable; lowering a limit below use only warns; bought add-ons are hidden, not deleted; duplicate-question warning. |
| D-35 | Wireframes as **ASCII boxes in markdown**, not HTML. |
| D-36 | Sign-up length: **1, 3, 6 or 12 months**. The owner may see the parent's name and phone on the student portfolio. Package names: no names decided yet, so **Basic / Standard / Pro** are working names (easy to rename later). |
| D-37 | **V1: no answer check.** The owner just enters the question and its answer (keeps D-23). Usability finding U-01 is an accepted risk; revisit in V2. |
| D-38 | Usability fixes U-02, 03, 04, 05, 07, 09, 10, 11, 12, 13 approved and added to the wireframes. U-06 and U-08 waiting. |
| D-39 | U-06 ("Wrong number? WhatsApp us") is **deferred** until the sign-up pages get their detailed design. |
| D-40 | U-08 (Alt+1/2/3 type shortcuts) **left out for now**. Step 7 closed. |
| D-46 | Academies **can't see the questions** in an assessment, only level and count (stops leaks). Correct answers for students: after the Assessment ends (SD-2). |
| D-47 | One assessment can include students of **different levels**; each student automatically gets a paper for **their own level**. (OQ-2, delete vs archive students, waits for the supervisor.) |
| D-48 | Step 10 tester = **Aathi's supervisor** (design review). A real test with 3–5 academy owners comes later. |
| D-49 | **Tech stack:** Node.js + Express (backend API), React (Markitech website), PostgreSQL (database). Academy and Student apps stay Flutter (Obsidian plan). |
| D-50 | Design is now also split into **feature modules** in `design/modules/` (one file per feature). Academy and Student apps will be designed later as new modules. |
| D-51 | **Competitions are in website release 1** (2026-12-11), together with the SaaS part. Source: Obsidian `MT-AB-competition.md` and `MT-AB-M-CT.md`. Steps 3–9 and the modules need a competition update. |
| D-52 | **How a student gets into a competition exam:** answered (2026-12-12) with the **same Student-app login** they already have; no separate exam code. The exam details message just gives the competition, date and time. Closes OQ-5. |
| D-53 | **Competition fees:** the academy collects the money from its students, then registers and pays Markitech on their behalf. It can **pay at registration** or **register now and pay later**, before the exam. Paid → the student is allowed in and gets their exam details. Not paid by the exam → the registration is **deleted from the database**. |
| D-54 | **Competitions have no plan limits.** They don't count against an academy's student or assessment limits, and a student can join any number of competitions. |
| D-56 | Agreed (2026-12-11): academies can **pay until the exam opens** (no separate pay-by date); when unpaid registrations are deleted, **no message** goes to the academy; releasing results **asks to confirm and can't be undone**. |
| D-57 | (2026-12-11) **No paper preview or re-pick** for competitions, and **no "level at registration" rule**. The exam screen works like an online assessment: **one question at a time**, one answer box, **Save & next**. Nothing more. *(Skip added by SD-5.)* |
| D-58 | Agreed (2026-12-11): an unpaid registration **holds its seat** until the exam opens; the **fee locks** once anyone has paid (seats can't go below registered); paid students who never start show as **"Absent"**, no rank; a **₹0 fee** counts as paid at once; usability fixes **U-14 to U-18** approved. |
| D-59 | (2026-12-12) A competition **always covers every level** (Pre-level to Level 8); there is no level choice. The owner sets **one number of questions** for all levels (**default 100**). If any level is short in the bank, Open registration is blocked. Replaces the per-level counts in Obsidian rule 3. |
| D-60 | (2026-12-12) A registration follows the student's **current level** until the exam opens; then the level is **locked** for the paper and the rank. |
| D-61 | (2026-12-12) The owner can **mark competition fees as paid by hand**, the same as plan payments (ADR AOS26-0001). |
| D-62 | (2026-12-12) The academy **or the owner** can **withdraw an unpaid registration**; the seat frees up. Paid ones can't be withdrawn (refunds, OQ-4). |
| D-63 | (2026-12-12) Only a **Draft** competition can be deleted; competitions can't be cancelled after registration opens in release 1 (refunds, OQ-4). Release 1 builds the owner side plus the registration, payment and exam rules as **tested backend code**; the Academy and Student app screens come later. |
| D-64 | (2026-12-12) Competitions sit **outside the plan** (extends D-54): an academy whose plan has expired (read-only, D-26) can still register, pay and withdraw for competitions, and its paid students sit the exam. |
| D-65 | (2026-12-12) A student with a **paid** registration in a competition whose results aren't released yet **can't be deleted** ("Asha is in Winter Cup (paid). Delete after the results are out."). Deleting a student withdraws their **unpaid** registrations automatically. Past results after a delete wait for OQ-2. |
| D-66 | (2026-12-12) **Slots.** The owner sets the exam day and a from/to time on **whole hours** (one day only); the system splits it into **one-hour slots** (9:00 to 21:00 = 12 slots). Seats are a **total** for the competition, not per slot. The academy picks a slot per registration and can **move** it until registration closes. A student can start any time inside their own slot and gets the full time limit, but never past the slot's end; time limit max 60 min. Missing the slot = **Absent**, no retake. The slot shows on S-17 (column + filter) and in the exam details message. |
| D-67 | (2026-12-12) **Registration closes when the first slot opens**, for everyone: unpaid registrations are deleted, levels lock and papers are drawn then (replaces "when the exam opens" in D-53, D-56, D-58, D-60). Ranking tie-break **"earlier submission" is dropped**: same marks → less time taken → shared rank, across all slots. |
| D-68 | (2026-12-12) **Each student gets their own random paper**: the set number of questions drawn at random from the bank for their level (bank assumed ~1000 per level), drawn and copied for every paid student when the first slot opens. Same bank as assessments. Replaces the one shared paper per level. Fair only if questions within a level are about equally hard (A-6/A-7). |
| D-69 | (2026-12-12) The **owner can open one student's paper**, answers and ✓/✗ on S-17 (for disputed marks). Academies still can't see questions (D-46). |
| D-70 | (2026-12-14) **Academy standing is worked out, not stored.** Expired = the plan end date has passed (or the row says expired), checked every time against the clock, with no daily job. One server module (`back/src/services/academy.standing.js`) decides what an academy can do: when expired it can't add or approve students, buy add-ons, change package now or send assessments; it can still renew, enter competitions (D-64), have its limits or end date changed by the owner, edit or delete students and pause its login. "Login paused" shows first on the badge, but expiry rules still apply. The API sends the standing and what the academy can do with reasons; the website only shows them. Fixes a live D-26 gap where expired academies could still add and approve students. |
| D-71 | (2026-12-14) **Competition attempt module.** One server module (`back/src/services/competition.attempt.js`) owns a student's exam attempt: start, save an answer, submit, auto-submit and the student's result, with the clock passed in. The Slot window and the deadline (the earlier of start + time limit and the Slot's end, D-66) are worked out in one place, and the auto-submit SQL uses the same rule. Answers are marked with the same "is this answer right" rule as the question bank (`question.rules.js`). **Absent** has one definition: a paid student with no attempt (glossary); a student still inside the exam is not Absent. No change to what students can do. *(Chosen by Claude on Aathi's ask, 14 Dec review candidate 3; Aathi can change it.)* |
| D-72 | (2026-12-14) **Student lifecycle module.** One server module (`back/src/services/student.lifecycle.js`) decides adding, approving and deleting a student, each with a reason when it can't, and asks the Academy standing module (D-70). The delete guard stays as ticket #37 set it: a student with any assessment attempt or any competition registration can't be deleted (this replaces the delete part of D-65; past results after a delete still wait for OQ-2). The API sends `canDelete` with the reason, and the delete dialog only shows it. Approving sets the status and the new login in one transaction; the email goes after, and a failed email shows as "not sent" with Send login to try again. *(Chosen by Claude on Aathi's ask, candidate 4.)* |
| D-73 | (2026-12-14) **Message transport seam.** Each channel (email, WhatsApp) sends through a transport (`back/src/services/transport.js`) with `ready`, `notReady` and `send`. Adapters: email log, Resend, Brevo, SMTP; WhatsApp none, Meta; and an in-memory one for tests. The transport is chosen from the settings each time a message goes, so no restart is needed, and new tests swap in the in-memory one with `useTransports` instead of patching globals. Same behaviour as today: a channel that isn't set up still logs the message as "not sent". No new provider and no setting change on Render. *(Chosen by Claude on Aathi's ask, candidate 5.)* |
| D-74 | (2026-12-14) **The server sends the words.** For every code the API sends in a row (payment purpose as `description`, student and competition status as `statusWords`, message trigger as `triggerWords`, reminder as `name` and `when`), it also sends the words to show, from one table per kind in `back/src/services/words.js` (payment purposes stay in `plan.controller.js`); the website shows them and keeps no copy. Colours stay on the website, and so do the choices in filter dropdowns. Purchase prices and GST come from the Quote (spec #50). The website may still preview GST while the owner types a price, but the saved figure is the server's. One set of reminder words everywhere: "Plan ends in 1 day" and "Plan expired" (the Settings table's words), so the message log stops saying "Plan ends tomorrow" and "Plan ended". *(Chosen by Claude on Aathi's ask, candidate 6.)* |
| D-75 | (2026-12-14) **Every table on the website sorts** (client ask). A click on a column header sorts ascending, a second click descending, a third goes back to the page's normal order; an arrow shows which. Columns with only buttons don't sort. Lists with pages (Students, Payments, Assessments) sort **on the server** across all pages, and the sort stays in the address bar like the filters (the CSV export follows it). Every other table sorts in the browser. Numbers and dates sort as values, empty cells go last. |
| D-76 | (2026-12-15, recording spec #50 and PR #61) **The server prices every plan purchase.** One pure module (`back/src/services/plan.quote.js`) gives the Quote (glossary) for the first plan, a renewal, a package change now and an add-on: base amount, 18% GST, total, and what the purchase gives. No price rule changed: the first plan and an add-on recorded by hand on the Payments page keep the total the owner types; a renewal, a package change and an add-on at list price are fixed. The website shows the Quote and sends its total back; if the price changed since it was shown, the save is refused with "The price changed, check it again." and the dialog loads the new Quote. Whether the students fit a smaller package is checked again with the academy locked, and a package change paid later (by hand or Razorpay) after more students were added is flagged "needs a look" and changes nothing. The competition fee is priced by the competition module. No migration. |
| D-77 | (2026-12-15, owner review) **Archive an academy instead of deleting it.** Academies are never deleted. The Owner can archive one and unarchive it again. Archiving only changes the list: an archived academy shows an Archived badge and sits at the bottom of the Academies list. It changes nothing else: its logins, its students' logins and its plan keep working, and all its data is kept. |
| D-78 | (2026-12-15, owner review) **Owner review fixes.** The Support item is off the top bar; the dashboard has no Renewals due tile, lists each waiting payment by name, and its Renew opens the Renew dialog; Undo on a limit or credit change and Retire on a package ask to confirm; the students table hides Mother's name and Email (still stored and in Edit); the student portfolio has no Messages sent card (students get no messages from us); Back on assessment results returns to where the Owner came from; the Print certificates button is off the competition page (page kept, D-55); a Question bank level has one tab per type: Addition shows each number in its own column, top to bottom like the sum on paper, then the answer, and Multiply and Divide show the first number, the second number and the answer; Mark as paid works on a demo payment, whose made-up Razorpay link needs no cancelling on Razorpay. |
| D-79 | (2026-12-17, short papers fix) **The question bank can't run short under an open competition.** Opening registration, raising a competition's number of questions, deleting a question and moving a question to another level all wait their turn on one bank lock, so two of them can't slip past each other. While a competition is in Registration open, a delete or move that would leave a level with fewer questions than its count is refused: "L3 would have 99 questions, and Spring Cup needs 100." If a paper still comes out short when the papers are drawn, that student is marked out of the questions they got, and the competition page warns the Owner. Builds on D-59. |
| D-80 | (2026-12-17, architecture review) **One set of rules for sorting and status words.** On every table, empty cells sort last in both directions, on the website and on the server. One website file (front/src/lib/sortRows.js) owns the sort rules. Lists with pages (Students, Payments, Assessments) still sort text letter by letter ("Level 10" before "Level 2"), where tables without pages sort it the natural way; changing that needs a database change and these columns are mostly names, emails and phone numbers, so it stays. The Students and Competitions Status filters use the server's status words (D-74), checked word for word by a test; Academies, Payments and Assessments filters are later work. |
| D-81 | (2026-12-23) **The Student app has its own decisions list, SD-1 to SD-19**, in [AOS26-student-app-decisions.md](AOS26-student-app-decisions.md), and its spec in [AOS26-student-app-spec.md](AOS26-student-app-spec.md). The app's code lives in its own repo, [AOS26-student-app](https://github.com/TNlucfer01/AOS26-student-app). They change two older decisions for students: Skip on the exam screen (D-57) and the blue theme (D-43). |
| D-82 | (2026-12-23) **An edit can't strand a registered student.** The owner's new exam hours are refused while any student, paid or not, is registered in a slot they would drop; the academy moves the student first. If the exam day changes, or an academy moves a paid student's slot, that family gets a new in-app message with the right day and slot. Editing, moving, withdrawing and paying all wait their turn on the competition, so registration can't close half way through one. |
| D-83 | (2026-12-23) **One result per attempt.** The level shown is the level of the paper the student sat, not their level now. The total is the number of questions on **their own** paper. Accuracy is right answers out of **all** its questions, skipped ones too, the same as competitions (D-79), also when the clock hands it in. The rules live in `back/src/services/attempt.result.js`. |
| D-84 | (2026-12-23) **Held credits count as taken.** Credits held by running assessments count in the 80% and 100% usage alerts, and a package change can't take the total below used + held. The credit history's balance still leaves held credits out: how many were held at the time isn't stored. |
| D-85 | (2026-12-24) **A new plan starts with all its credits.** When a plan renews while an assessment is running, the credits it holds are charged to the old plan. What is left after that ends, which is the number the Academy app warns about. When that assessment closes, students who never started give nothing back, because their credits belonged to the plan that ended. All credit changes live in `back/src/models/credits.model.js`. |
| D-86 | (2026-12-24, architecture review) **The Owner's edit of a Level is not a Promotion.** When the Owner changes a student's Level on the website, up or down, it is a correction: it goes in the Level history with its note, and there is no certificate and no message to the family. Only Promote in the Academy app gives those. One table, `LEVEL_MOVES` in `back/src/models/levelMove.model.js`, says what each kind of move does. |
| D-87 | (2026-12-24, architecture review) **The server also says what happened to a message.** Every route that sends one (login, payment link, reminder, message, resend) answers with `words` beside the status, such as "Email sent to …" or "WhatsApp not sent: no number is saved.", from `back/src/services/messageResult.js`. This is D-74 for messages: the website shows the words and picks only the colour. |
| D-88 | (2026-12-25, Academy app spec #184) **Academies get Phone alerts.** Plan and limit Reminders go as a Phone alert as well as by email, with the same Settings switch, once per plan and only from 9 am to 8 pm India time. Three kinds of Competition news go only as a Phone alert: registration opened (at once, to every active academy), unpaid entries (the day before the exam) and results out. An alert reaches every phone logged in since the last password change, and none while the login is paused. A failed alert is not sent again and never stops what it is about. The Owner's **Remind** sends an email and a Phone alert instead of WhatsApp (changes D-32). |
| D-89 | (2026-12-25) **A Student's password is one a parent can work out:** the first 4 letters of the child's name in small letters, then the last 4 digits of the parent's phone (`S. Anu`, 9876543210 → `sanu3210`). Two students may have the same password. It is set on Approve and Send login, not when the name or phone is edited. Academies keep a random 12-character password. Student, father and mother names are saved in English letters only. The risk is written down in [ADR AOS26-0003](../docs/adr/AOS26-0003-student-password-from-details.md). |
| D-90 | (2026-12-27, spec TNlucfer01/AOS26-academy-app#198) **Many students at once from an Excel file.** The academy (app) or the Owner (website) uploads the template filled in. The good rows are added, all together, as Waiting approval; a row with a mistake is listed with its reasons and not added, judged by the same rules as the form. A row with the same name and parent phone as a student already there, or as an earlier row, is skipped, so the corrected file can be sent again. When the good rows don't fit the student limit nothing is added. Up to 500 rows and 1 MB, `.xlsx` only; the file is not kept. Several waiting students can be approved together, 5 in a call, because each password takes the server a second or two. One module, `back/src/services/student.import.js`, decides for both apps. |
| D-55 | **Certificate placeholder** (until certificates are designed): student name, level, rank, competition name, date. |
| D-30 | **Deleting a question removes it from the bank for good**, but past results still show it as the student saw it. Works because sent assessments store their own copy of each question (D-27). |
| D-29 | **3 packages** + add-on packs (extra students, extra assessments). Sign-up form = academy name, owner name, phone, WhatsApp, email, address, logo, short description. Academy starts **instantly** after payment. Menu = Dashboard · Academies · Packages · Payments · Question bank · Students (Competitions in R2). *(Lucy's suggestions, accepted as "everything else is fine")* |

## Assumptions to check (A-n)

| ID | Assumption | Check by |
|----|------------|----------|
| A-1 | Marking paper tests takes the admin several hours each test cycle. | ✅ Confirmed by Aathi (2026-12-11) |
| A-2 | Children aged 4–7 usually take the test on a **parent's** phone, with the parent nearby. | ✅ Confirmed (2026-12-11) |
| A-3 | Children aged 4–7 can't reliably type a username and password alone. | ✅ Confirmed (2026-12-11): the **parent or the academy** logs the child in |
| A-4 | Families have an email address the academy can use. | ✅ Resolved (2026-12-11): the **academy enters** the email. It can be the parent's or the academy's own, so student emails **don't need to be unique** |
| A-5 | Tests are taken at home, not at the academy. | ❌ Wrong (2026-12-11): tests are taken **both at home and at the academy** |
| A-6 | There are about 9 levels (0–8). The rules for each level aren't decided yet. | ⏸ Decide when we design the question bank part |
| A-7 | Higher levels have more digits, more rows, and later multiplication and division. | ⏸ To be confirmed in the question bank part (Obsidian QB note says multiply at 5–7, divide at 8) |
| A-8 | Year 1 = 5–6 academies with 50–100 students each. | Track real sign-ups |
| A-9 | Academy owners are comfortable doing all their work in a phone app (incl. bulk promote). | Watch 2–3 owners use the prototype |
| A-10 | Academy owners will self-register and pay online without help. | Usability test of the sign-up flow |
| A-11 | The Markitech owner uses the website on a laptop/desktop. | Ask Aathi |
| A-12 | Typing ~9,000 questions by hand is doable before launch (~50 hours). | 🔄 Changed (2026-12-11): the bulk of the questions will be **inserted by AI (or by Lucy)**, not typed one by one. Hand typing stays for fixes and extras |

*Updated 2026-12-11: A-1 to A-5 answered. A-6 and A-7 wait for the question bank part.*

## Open questions for the client

1. ~~What's the promotion rule for each level?~~ Answered: no rules, the academy decides from results (D-6).
2. ~~Are tests taken at home, at the academy, or both?~~ Answered: both (A-5).
3. How many students, and how many tests a month? (Needed for success measures.)
4. What should a certificate show? *Placeholder for competitions agreed (D-55); full design later.*
5. ~~How does a student enter a competition exam: username + password, or a code?~~ Answered: the same Student-app login (D-52).

## What you learned

- Step 1: A problem statement describes the **pain**, not the features. Features come later.
- Step 2: The user's age changes everything. A 5-year-old on a phone needs a very different screen from an adult on a laptop.
- Step 3: Splitting into versions lets you ship something useful early and learn before building more.
- Step 4: Pages should be named in the users' words, and every feature needs a page to live on.
- Rework: When the source of truth changes, go back and fix the early steps first. Building flows on an outdated problem makes every later step drift.
- Step 1 (v2): One system can have several problem statements, one per app or user. Design the one you're building first in detail.
- Step 2 (v2): Personas follow goals, not job titles. The Markitech owner mainly *watches* the business, so most of their screens are view-only.
- Step 4 (v2): Small tasks (record a payment, change a limit) work best as dialogs. Every number on a dashboard should link to the list behind it.
- Modules: Steps answer "why"; modules answer "what to build". Generating modules from one source keeps them from drifting apart. Build order follows dependencies, and also follows real-world time needs (start the question bank early).
- Step 10: Write test tasks as situations ("find who needs a renewal call"), not instructions ("click Renewals"), and don't help the tester. Being stuck *is* the finding. End by asking for a commitment, not compliments.
- Step 9: In a multi-academy system, the backend gets the academy from the login, never from what the app sends, so one academy can never read another's data.
- Step 8: Use colour *roles* (brand, danger, success…), not raw colours, so a brand change is one edit. Always calculate contrast, don't guess it.
- Step 7: Rate each problem by harm, not by how easy it is to spot. A tiny unchecked box (the answer field) can be the biggest risk in the whole product.
- Step 6: Give every screen one main action in a predictable place, and every empty list a "what to do next" message.
- Step 5: Flows show what screens alone hide: payment webhooks, empty states, failed messages, and "what if they click twice?".
- Scope change: when a big feature moves into a release, walk it through **every** step (stories → pages → flows → screens → data → tests), not just the scope list. Each step catches something the others miss (e.g. step 5 found the "last seat" race between two academies).
- Step 3 (v2): Acceptance criteria ("Given… when… then…") turn vague features into checkable rules, and they show hidden questions (e.g. what happens to old tests when a question is edited?).
- Sorting (2026-12-14): one shared Table means one change reaches every page. But a list that loads one page at a time must sort on the server, or the owner only sorts the 25 rows on screen.
