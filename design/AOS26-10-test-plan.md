AOS26

# Step 10 — Test plan (Markitech website, release 1)

> **Why this step:** No design is right the first time. We put the wireframes in front of someone, give them **realistic tasks**, and watch where they hesitate or get confused, *before* any code is written. Fixing a sketch costs minutes; fixing built code costs days.
>
> **Honest limit:** the only tester for now is Aathi's **supervisor** (D-48). They know the product, so they'll find fewer problems than a real academy owner would. Treat this as a **design review**, and plan a real usability test with 3–5 academy owners later (round 2 below).

**Goal:** check that the Markitech owner can do the 6 daily jobs without help, and that the sign-up makes sense to someone paying for the first time.
**Prototype:** the ASCII wireframes in [AOS26-06-wireframes.md](AOS26-06-wireframes.md), printed or shown on screen, one screen at a time.
**Date:** to be set with the supervisor. **Time needed:** about 45 minutes.

## Participants

| # | Who | Plays which persona | Notes |
|---|-----|---------------------|-------|
| 1 | Aathi's supervisor | P-1 Markitech owner (tasks T1–T7). There is no public sign-up: the owner adds academies (decision of 11 Dec 2026) | Knows the product. Ask them to "think like someone seeing it for the first time" |
| later | 3–5 academy owners (round 2) | P-2 | The real test of sign-up and, later, the Academy app |

## How to run it (for Aathi)

1. **Say this at the start:** "We're testing the design, not you. There are no wrong answers. Please think aloud: say what you're looking for and what you expect."
2. Read **one task at a time**. Show the screen where the task starts.
3. Ask "What would you click?", then show the next screen they'd see.
4. **Don't help or explain.** If they're stuck for over a minute, note it and move on. Being stuck *is* the finding.
5. Write down: where they hesitate, what they say, and anything they expected but didn't find.
6. After each task, ask: "How easy was that, from 1 (very hard) to 5 (very easy)?"

*Why no helping:* real users won't have you next to them. If you explain the screen, you hide the exact problem you're trying to find.

## Tasks

Tasks are written as **situations**, not instructions. Good: "Find out who needs a renewal call". Bad: "Click the Renewals card".

| T | Scenario (read aloud) | Starts on | Success means |
|---|----------------------|-----------|---------------|
| T1 | "It's Monday morning. Find out which academies you should remind to renew, and remind the most urgent one." | S-05 | Picks the expired academy first and clicks "WhatsApp" |
| T2 | "An academy called Kids Math says they can't add more students. Find out why." | S-05 | Reaches S-06 or S-07 and spots 50/50 "!" |
| T3 | "You've agreed to give Kids Math 20 extra students free for the festival. Do it." | S-07 | Opens Change limits, types 70, adds a reason, saves |
| T4 | "Add these 3 questions to Level 2: 34 × 7 = 238, 45 + 12 − 8 = 49, 96 ÷ 4 = 24." | S-10 | All 3 saved with the right type, without leaving the page |
| T5 | "You typed question #210 wrong; the answer should be 49. Fix it." | S-11 | Finds #210, edits, saves |
| T6 | "A parent calls about a student called Asha at Sri Abacus. Find her latest result." | S-05 | Reaches S-14 via Students search |
| T7 | (as the Markitech owner) "A new academy with 60 students has called you. Add it: choose a package and how many months, then record that they paid in cash. If they haven't paid yet, save it as Not paid yet." | S-06 (Add academy) | Picks a package that fits 60 students, chooses the months, understands the total with GST, records a manual payment or picks Not paid yet |
| T8 | "Set up a competition for levels 0 to 2 on 20 December, 10 to 12, 15 minutes, 200 seats, ₹150." | S-05 | Reaches S-16, fills it, times in the right order, opens registration |
| T9 | "The Winter Cup is marked. Let families see the results on 22 December at 6 pm, and print certificates for Level 2 students with 25 marks or more." | S-15 | Sets the result time in D-3 (not Now), filters L2 + ≥ 25, prints |

## Questions after the tasks

1. "What was the most confusing moment?"
2. "Was anything missing that you expected to find?"
3. "Which screen would you use most, and is it easy enough?"

## Commitments to ask for (end of session)

A session that ends with only "looks good!" hasn't taught us much. Ask the supervisor for **concrete next steps** (a *commitment*: time, an introduction, or a decision):

| Ask | Unblocks |
|-----|----------|
| Logo + brand colour hex codes | Step 8 (visual guide) |
| A font per app (D-44) | Step 8 |
| Package prices (pricing is parked) | Sign-up (US-05) and packages (US-08), a **launch blocker** |
| OQ-2: delete or archive students? | Data model, Academy app |
| OQ-1: show correct answers to students? | Student app |
| An introduction to 2–3 academy owners | Round 2 usability test, and checking assumptions A-1, A-2, A-9, A-10 |

## Results (fill in after the session)

| Task | Done? (yes / partly / no) | Ease (1–5) | Problems seen | Severity (1–4) | Fix |
|------|---------------------------|------------|---------------|----------------|-----|
| T1 | | | | | |
| T2 | | | | | |
| T3 | | | | | |
| T4 | | | | | |
| T5 | | | | | |
| T6 | | | | | |
| T7 | | | | | |
| T8 | | | | | |
| T9 | | | | | |

## Changes made (fill in after)

- … (which design file was updated, and why)

## Success measures after launch

Linked to the "success looks like" table in step 1:

| Measure | Target |
|---------|--------|
| Academies that finish sign-up + payment without contacting Markitech | 80%+ |
| Renewals missed because nobody reminded the academy | 0 |
| Owner's morning check (dashboard → reminders sent) | under 2 minutes |
| Academies signed up in year 1 | 5–6 (A-8) |
