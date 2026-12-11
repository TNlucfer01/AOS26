AOS26

# Step 2 — Users and Personas

> **Why this step:** A persona is a believable person built from what we know about real users. It helps us ask "would *this* person understand this screen?" instead of designing for ourselves. Every detail not backed by real research is marked as an assumption (A-n).
>
> **Rewritten 2026-12-10** for the 3-app system (D-14). P-1 is detailed because we design the Markitech website first (D-15). P-2 and P-3 get more detail when we design their apps.

## Research done

| Who | Method | Date | Key point |
|-----|--------|------|-----------|
| Aathi (product owner) | Own knowledge, Q&A with Lucy | 2026-12-10 | "They use the physical way to evaluate the answers and publish the results" |
| Aathi | Obsidian plan notes | 2026-12 | 3 apps, SaaS limits, competitions, promotion rules |

No academy owners, students or parents interviewed yet (D-16).

## Patterns found

1. Academies do everything on paper: marking, results, growth tracking (Aathi).
2. The biggest academy pains are **marking time**, **seeing growth** and **time wasted** (Aathi).
3. The Markitech owner works **alone** and mainly needs to **watch** the business (D-18). Most screens are view-only.

---

## P-1 · Markitech owner, "The one-person control room" ⭐ (design first)

| | |
|---|---|
| **Uses** | Markitech website (React) |
| **Device** | Laptop / desktop (A-11) |
| **Context** | Runs the whole platform alone (D-18). Checks the website daily. |
| **Goals** | 1. Know each morning who needs a renewal follow-up. 2. See money this month. 3. See active academies. 4. Build a question bank of ~1000 questions per level by hand (D-19). 5. Look up any student in any academy. |
| **Frustrations (expected)** | Chasing renewals by WhatsApp, tracking limits in Excel, slow data entry |
| **Morning dashboard** | Renewals pending (count + list), money this month, active academies |
| **Powers** | Full control over academies, plans and the question bank. **View-only** for students (no edit, no delete). |
| **Tools already owned** | Razorpay (payments), WhatsApp API (messages) |
| **Success for them** | Opens the dashboard, sees who to follow up with in under 1 minute, and never misses a renewal |
| **Evidence** | Aathi's direct answers (D-18 to D-21) |

## P-2 · Academy owner, "Tired of marking"

| | |
|---|---|
| **Uses** | Academy app (Flutter, mobile only) |
| **Context** | Runs an academy of 50–100 students. Today marks paper exams and publishes results by hand. |
| **Goals** | Run tests without marking, see each student's growth, promote students when *they* decide (the system never promotes on its own), join Markitech competitions |
| **Frustrations** | Hours of marking, hard to see growth, wasted time |
| **Touches the Markitech website?** | Yes, once: **self-registration and online payment** (D-20). Renewals and upgrades happen in the app. |
| **Evidence** | Aathi's knowledge; tech comfort and phone habits are A-9 |

## P-3 · Student (with parent), "Did I move up?"

| | |
|---|---|
| **Uses** | Student app (Flutter, mobile) |
| **Context** | Pre-level to level 8. Young children often use a parent's phone (A-2). The parent uses the **same student login** to check progress (D-17). |
| **Goals** | Take the test, see the result instantly, see growth and achievements |
| **Frustrations (expected)** | Losing answers if the internet drops, small buttons, forgetting the password |
| **Note** | We don't store age (Obsidian note: "remove the age from all places"). Screens should still suit young children: big buttons, few words. |
| **Evidence** | Aathi's knowledge; A-2, A-3 |

---

## Account creation (updated for the Obsidian plan)

Replaces the earlier suggestion that had a separate parent login.

1. The **academy** creates the student in the Academy app (or approves a request).
2. The system generates a **roll no** (unique across all academies) and a **password**.
3. On approval, the login is sent to the parent by **WhatsApp** (the WhatsApp API already exists) and/or email.
4. Every student has their **own** login, never shared, even between siblings.
5. If a student moves to another academy, they get a **new record, roll no and login**. The old record stays with the old academy.
