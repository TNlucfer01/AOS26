AOS26

# Step 1 — Problem

> **Why this step:** If we can't say the problem in one sentence, we'll build features nobody needs. Every later decision is checked against this sentence.
>
> **Rewritten 2026-12-10** for the Obsidian master plan (D-14), focusing on the Markitech website (D-15). The old single-academy version is replaced.

## The whole system in one line

Markitech sells an abacus test platform to academies (SaaS). There are 3 apps on 1 shared backend: the **Markitech website** (us), the **Academy app** (Flutter, mobile) and the **Student app** (Flutter, mobile).

## Problem statements

**Academies (the root pain):** Abacus academies mark exams on paper and publish results by hand, which wastes hours of marking time, makes it hard to see each student's growth over time, and wastes time in general.

**Markitech website (what we design first):**

> **Markitech's owner needs one place to sell subscriptions to many abacus academies, control each academy's limits, build a question bank for 9 levels, and see every student, without tracking payments, renewals and limits by hand.**

*Status: agreed by Aathi on 2026-12-10 ✅ (step gate 1 passed, provisional until tested)*

## Job stories

A "job story" is the progress a person is trying to make: *"When [situation], I want to [action], so I can [outcome]."*

| Who | Job story |
|-----|-----------|
| Markitech owner | When I start my day, I want to see renewals due, this month's money and active academies, so I know who to follow up with. |
| Markitech owner | When a new academy pays online, I want their account and limits set up automatically, so I don't do it by hand. |
| Markitech owner | When I build the question bank, I want to type questions quickly level by level, so 1000 per level is realistic. |
| Markitech owner | When an academy asks for help about a student, I want to find that student across all academies, so I can answer without asking them for details. |
| Academy owner | When an exam ends, I want answers marked instantly, so I don't spend hours marking and can publish results the same day. |
| Academy owner | When I decide on promotions, I want to see each student's growth across tests, so I promote the right students. |
| Student / parent | When a test finishes, I want to see the result and progress, so I know the classes are working. |

## Today's way and its pain

| Current way | What goes wrong | How often | Cost |
|-------------|-----------------|-----------|------|
| Paper exams, marked by hand by the academy | Slow, tiring, totals go wrong | Every test cycle | Hours of the teacher's time |
| Results published by hand | Late, more work | Every test cycle | Parents wait, admin time |
| Growth tracked on paper (or not at all) | Hard to see if a student is improving | Every promotion decision | Wrong or slow promotions |
| Paper stored in the academy | Hard to find old results | Ongoing | Space, lost records |
| (Markitech side) No system yet | Would need Excel + WhatsApp to track academies, payments, renewals | Daily, once academies sign up | Missed renewals, lost money |

## Scale (from Aathi)

- **5–6 academies** in the first year
- **50–100 students** per academy, so about **250–600 students** in total

*Why this matters:* this is small. We don't need complex performance work for the SaaS side in year 1. Competitions (**release 1**, D-51) are the only place where many students hit the server at once, so the exam must load the full paper once at the start and be load tested before the first big competition (Obsidian competition rule 6).

## Success looks like

| Measure | Today | Target |
|---------|-------|--------|
| Time to mark a test | Hours (A-1) | Instant (under 5 seconds after submit) |
| Time from test end to published result | Days (A-1) | Same moment the student submits |
| Academy onboarding | — | Self-register, pay, get login with no Markitech work |
| Missed renewals | — | 0 (automatic reminders at 80% / 100% / expiry) |
| Academies signed up in year 1 | 0 | 5–6 |

## Assumptions to check

Listed in [AOS26-00-overview.md](AOS26-00-overview.md): A-1, A-8, A-9, A-10.

## Evidence

From Aathi's knowledge as the product owner (D-16). No conversations with academy owners yet, so the academy-side pain is **provisional**.
