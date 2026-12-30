AOS26

# Step 9 — Data and roles (shared backend, all 3 apps)

> **Why this step:** Every app stores information about *things* (called **entities**: an academy, a student, a question) that are linked to each other: an academy has many students, a student takes many assessments. Deciding this now, plus **who can see or change what**, prevents most surprises later, especially with 3 apps on 1 backend.
>
> This is a **design-level** model (what is stored and why), not the final database schema. The developer turns it into tables later.

## Decisions

| ID | Decision |
|----|----------|
| D-46 | Academies **can't see the questions** in an assessment, only "Level 2 · 50 questions". *Why:* stops papers leaking to students in advance (a parked risk). |
| — | Whether students see the **correct answer** next to their wrong ones: yes, but only after the Assessment has ended (SD-2). |

## Roles (who uses the system)

| Role | App | Sees |
|------|-----|------|
| **Owner** (Markitech) | Website | Everything, across all academies |
| **Academy** | Academy app | Only **its own** students, assessments, results, plan; open competitions, and its own registrations and payments |
| **Student** (+ parent, same login, D-17) | Student app | Only **their own** profile, assessments, results |
| **Public** | Sign-up page | Packages and prices only; can create a new academy by paying |
| **System** | Background jobs | Sends reminders, marks answers, enforces limits |

## Entities

| Entity | Key fields | Created by | Owned by | Lifecycle |
|--------|-----------|-----------|----------|-----------|
| **Owner** | email, password (hashed) | Set up once | Markitech | — |
| **Package** (3) | name, price per month, student limit, assessments per month | Owner | Markitech | — (always 3, D-29) |
| **Add-on** | name, price, gives (extra students / extra assessments), shown on sign-up | Owner | Markitech | shown ↔ hidden (never deleted once bought, D-34) |
| **Academy** | name, logo, description, owner name, phone, WhatsApp, email, address, login, status | Public (sign-up) | Markitech (data), academy (day-to-day) | paying → **active** → **expired (read-only)** → active again on renewal. Expired is worked out from the plan end date each time, not stored (D-70) |
| **Subscription** | academy, package, months (1/3/6/12), add-ons, start, end, **price locked at purchase** | System (after payment) | Academy | active → ended |
| **Limit override** | academy, what changed, old → new, reason, date | Owner | Markitech | — (log, never edited) |
| **Payment** | academy, amount, what for (new / renew / upgrade / add-on / **competition fee**: competition + registrations), Razorpay ID, status, date | System (Razorpay webhook) | Markitech | pending → paid / failed |
| **Academy phone** | academy, Firebase token (one token belongs to one academy) | Academy app, after login | Academy | registered → forgotten when Google says it is gone |
| **Notification log** | academy, trigger (80%, 100%, 7/3/1 days, expired, Remind, Competition news), channel, status, tries, date | System / Owner | Markitech | sending → sent / failed (after 3 tries) |
| **Question** | level, type (add/sub, multiply, divide), numbers, answer (typed, D-37) | Owner | Markitech | active → deleted (D-30) |
| **Student** | academy, name, parent name, parent phone, WhatsApp, email (entered by the academy; parent's or academy's own, **not unique**, A-4), level, **roll no (unique across all academies)**, login | Academy | Academy (Markitech can view) | waiting approval → **active** → archived |
| **Student group** | academy, name (once in an academy) | Academy | Academy | made → deleted (its students stay, D-95) |
| **Assessment** | academy, name, ID, level(s), time limit, number of each question type, status | Academy | Academy | draft → **sent** → closed |
| **Assessment question** (a **copy**) | assessment, **level** (one paper per level, D-47), position, type, numbers, answer, copied from question ID | System (on send) | Academy | fixed forever. This copy is why D-27 and D-30 work |
| **Attempt** | assessment, student, started at, submitted at, score, accuracy %, time taken | System (when the student opens it) | Student | assigned → started → submitted / auto-submitted |
| **Answer** | attempt, assessment question, answer given, correct?, time | Student | Student | saved as soon as answered (survives internet drops) |
| **Promotion** | student, from level → to level, by academy, date, note | Academy | Academy | — (the system never promotes by itself) |
| **Competition** (R1, D-51) | name, ID, description, number of questions (same for every level, D-59), exam day + from/to whole hours (split into 1-hour slots, D-66), time limit (max 60 min), total seats, fee per student, result release time | Owner | Markitech | draft → **registration open** → **exam live** (registration and payment end here) → marked → **results released** |
| **Competition paper** (a **copy**, one per student, D-68) | registration, position, type, numbers, answer, copied from question ID | System (when the first slot opens) | Markitech | drawn at random from the bank for the student's level; fixed forever once copied (no re-pick, D-57) |
| **Registration** | competition, student, academy, **slot**, level (locked when the first slot opens), paid?, payment, registered at | Academy | Academy | unpaid → **paid**; unpaid when the first slot opens → **deleted** (D-53, D-56); slot can move until then (D-66) |
| **Competition attempt** | registration, started at, submitted at, score, time taken, rank in level | System (when the student starts) | Student | started → submitted / auto-submitted → marked |
| **Competition answer** | competition attempt, paper question, answer given, correct?, time | Student | Student | saved as soon as answered (Obsidian rule 5) |
| **Certificate** | competition attempt, made at, file (PDF) | Owner (bulk print) | Markitech | — (layout placeholder, D-55) |

**Why "Assessment question" is a copy:** when an assessment is sent, the system **copies** each question into it. Later edits or deletes in the question bank (D-27, D-30) change only the bank, never an assessment students already took. Old results stay exactly as they were.

## Relations

```mermaid
erDiagram
  PACKAGE ||--o{ SUBSCRIPTION : "is bought as"
  ACADEMY ||--o{ SUBSCRIPTION : has
  SUBSCRIPTION }o--o{ ADDON : includes
  ACADEMY ||--o{ PAYMENT : makes
  ACADEMY ||--o{ LIMIT_OVERRIDE : gets
  ACADEMY ||--o{ ACADEMY_PHONE : "gets alerts on"
  ACADEMY ||--o{ NOTIFICATION_LOG : receives
  ACADEMY ||--o{ STUDENT : has
  ACADEMY ||--o{ ASSESSMENT : creates
  QUESTION ||--o{ ASSESSMENT_QUESTION : "copied into"
  ASSESSMENT ||--|{ ASSESSMENT_QUESTION : contains
  ASSESSMENT ||--o{ ATTEMPT : "assigned as"
  STUDENT ||--o{ ATTEMPT : takes
  ATTEMPT ||--o{ ANSWER : has
  ASSESSMENT_QUESTION ||--o{ ANSWER : "answered in"
  STUDENT ||--o{ PROMOTION : gets
  COMPETITION ||--|{ COMPETITION_PAPER : contains
  QUESTION ||--o{ COMPETITION_PAPER : "copied into"
  COMPETITION ||--o{ REGISTRATION : has
  STUDENT ||--o{ REGISTRATION : "registered in"
  PAYMENT ||--o{ REGISTRATION : "pays for"
  REGISTRATION ||--o| COMPETITION_ATTEMPT : "sits as"
  COMPETITION_ATTEMPT ||--o{ COMPETITION_ANSWER : has
  COMPETITION_ATTEMPT ||--o| CERTIFICATE : gets
```

**How to read it:** `||--o{` = "one to many" (one academy has many students). `}o--o{` = "many to many" (a subscription can include several add-ons, and one add-on can be in many subscriptions).

## Permissions

✓ = allowed · 👁 = view only · own = only their own data · — = no access

| Entity / action | Public | Student | Academy | Owner | System |
|-----------------|--------|---------|---------|-------|--------|
| Packages & add-ons: view | ✓ (sign-up) | — | ✓ (upgrade) | ✓ | |
| Packages & add-ons: create/edit | — | — | — | ✓ | |
| Academy: create | ✓ (by paying) | — | — | — | ✓ |
| Academy: view | — | — | own | ✓ all | |
| Academy: edit profile | — | — | own | ✓ | |
| Academy limits: change | — | — | — (only by buying) | ✓ (with reason) | ✓ (on payment) |
| Payments: view | — | — | own | ✓ all | |
| Questions: view | — | only inside their own attempt | **— (D-46)** | ✓ | |
| Questions: create/edit/delete | — | — | — | ✓ | |
| Student: create/edit/approve | — | — | own | **— (view only)** | |
| Student: view | — | self | own | 👁 all | |
| Student: archive | — | — | own (see OQ-2) | — | |
| Assessment: create/send/close | — | — | own | — | |
| Assessment: view | — | own assigned | own | 👁 all | |
| Attempt + answers: create | — | self, while open | — | — | ✓ (auto-submit) |
| Results: view | — | self | own students | 👁 all | |
| Correct answers: view | — | ✓ after the Assessment ends (SD-2) | own students | ✓ | |
| Promotion: do | — | — | own | — | **never** |
| Reminders: send | — | — | — | ✓ (Remind: email + Phone alert) | ✓ (automatic) |
| Competition: create/edit | — | — | — | ✓ | |
| Competition: view | — | own registered | open ones | ✓ | |
| Registration: create/pay | — | — | own students | 👁 all | ✓ (delete unpaid when the first slot opens) |
| Competition paper: view | — | only inside their own attempt | **—** (like D-46) | ✓ | |
| Competition attempt + answers: create | — | self, while the window is open | — | — | ✓ (auto-submit) |
| Competition results: view | — | self, after release | own students, after release | ✓ all, any time | |
| Competition results: release | — | — | — | ✓ | ✓ (at the owner's set time) |
| Certificates: print | — | — | — | ✓ | |

## Multi-tenant safety

**Multi-tenant** means one system serves many separate customers (academies), and their data must **never** mix.

1. Every academy-owned record carries its **academy ID**.
2. The backend works out the academy from the **login**, never from what the app sends. *Why:* a modified app could send someone else's ID.
3. Every academy request is filtered by that ID. A student request is filtered by the student's own ID.
4. The owner role is the only one that crosses academies, and for students it's view-only.
5. **Test it:** log in as academy A and try to open a student of academy B. It must fail.

## Limits enforcement (from the SaaS rules)

- Checked **only when creating** something new (a student, an assessment). Work already started always finishes.
- **Competitions are never limited** (D-54): registrations don't count towards students or assessments.
- At 100%: only the new action is blocked; everything else works.
- Expired: read-only at once (D-26). Students can still see their history.
- Data is **never deleted** when a plan ends.

## Open questions

| ID | Question | Why it matters |
|----|----------|----------------|
| ~~OQ-1~~ | ✅ Decided (SD-2): students see the right answers **after the Assessment ends**, not on hand-in. | On hand-in they see marks and right, wrong or skipped |
| OQ-2 | Your Academy note says academies can **delete** students, but the SaaS rules say data is never deleted. Should "delete" really mean **archive** (hidden, but results kept)? | If it's a real delete, students' results and promotion history vanish. **Waiting for Aathi's supervisor** |
| OQ-4 | Can a competition be **cancelled**, and are fees **refunded** (fully, partly, never)? | Changes payments (Razorpay refunds) and what happens to registrations. Not designed yet |
| OQ-5 | How does a student enter a competition exam: username + password, or a code? (D-52) | Changes the Registration fields, the message sent after payment, and the Student app login |
| ~~OQ-3~~ | ✅ Decided (D-47): one assessment can include students of different levels; **each student gets a paper for their own level**. | Assessment stores the question copies per level; each Attempt uses the paper for the student's level |
