AOS26

# Step 7 — Usability review (Markitech website, release 1)

> **Why this step:** Good screens are clear, consistent, show what's happening, prevent mistakes, and don't make you remember things. **Nielsen's 10 heuristics** are the standard checklist for this. A *heuristic* is a rule of thumb, not a strict law. We check every wireframe (step 6) against each one, *before* any code exists, because fixing a sketch is free and fixing code isn't.
>
> **Severity:** 1 = cosmetic · 2 = minor, slows people down · 3 = major, causes mistakes · 4 = blocker, can cause real harm.

## Findings

| # | Screen / flow | Heuristic | Problem | Sev | Fix |
|---|---------------|-----------|---------|-----|-----|
| U-01 | S-12 Add question | 5 Error prevention | The owner types the answer by hand (D-23) and nothing checks it. Across ~9,000 questions some typos are certain, and a wrong answer **marks a child wrong** for a correct sum. | **4** | Keep typing the answer, but the system quietly calculates it too and **warns on mismatch**: "34 × 7 = 238, you typed 283. Save anyway?" → **Declined for V1 (D-37):** the owner just enters the question and its answer. Accepted risk; revisit in V2. |
| U-02 | S-04 Sign-up result | 1 Visibility of status | After Razorpay, our server waits a few seconds for the **webhook** (Razorpay's background message). The screen has no state for this, so it may wrongly show "failed" or nothing. | 3 | Add a **"Confirming your payment…"** state with a spinner, then success or failure |
| U-03 | All screens | 2 Match the real world / 4 Consistency | Mixed words: "tests", "tests/month", "assessments". The Obsidian notes renamed demo-tests to **assessments**. | 2 | Use **"Assessments"** everywhere (S-06, S-07, S-08, S-14, D-1, sign-up) |
| U-04 | S-05 Dashboard | 2 Match the real world | Button "Send WA": "WA" is an abbreviation not everyone reads as WhatsApp. | 1 | Label **"Send WhatsApp"** with the WhatsApp icon |
| U-05 | S-11 Delete question | 3 User control and freedom | Delete is permanent (D-30). A confirm dialog helps, but people click "Yes" on autopilot when doing many tasks. | 2 | Keep the confirm, and also show **"Deleted · Undo"** for 10 seconds; the real delete happens after that |
| U-06 | S-04 Sign-up result | 9 Recover from errors | If the academy typed a wrong WhatsApp number or email, the login never arrives, and they have no way to fix it. | 2 | Under the masked number: **"Wrong number? WhatsApp us"**, with Markitech's support number |
| U-07 | S-03 Sign-up | 10 Help | Help only appears on the failure screen. A confused academy owner on step 2 has nowhere to ask. | 1 | Small **"Questions? WhatsApp us"** link at the bottom of both sign-up steps |
| U-08 | S-12 Add question | 7 Flexibility and efficiency | Switching type (Add/Sub, Multiply, Divide) needs the mouse, which breaks the fast keyboard typing. | 2 | Shortcut keys **Alt+1 / Alt+2 / Alt+3**, shown next to each type |
| U-09 | S-03 Sign-up step 1 | 5 Error prevention | Phone and email typos are the main reason a login never arrives (U-06). | 2 | Check the phone is 10 digits and the email looks valid; on step 2 show **"Login will be sent to +91 98xxx 10210"** so they can spot a mistake before paying |
| U-10 | D-1 Change limits | 1 Visibility of status | No saving state; a double click could save twice and log the change twice. | 1 | Button shows **"Saving…"** and is disabled until it's done |
| U-11 | S-06 / S-07 | 4 Consistency | Bars are described in S-06 but S-07 Limits tab might draw them differently. | 1 | One shared bar component: same colours, same "!" at 100% |
| U-12 | S-05 Dashboard | 8 Minimalist design | "Good morning" adds nothing to the owner's task. | 1 | Replace with today's date, which helps when reading "ends in 3 days" |
| U-13 | S-14 Portfolio | 6 Recognition over recall | The graph shows accuracy and time, but the owner must remember which line is which. | 1 | Label each line at its end ("Accuracy", "Time") instead of a legend far away |

### Competition screens (added 2026-12-11, D-51) · fixes approved (D-58) and drawn into the wireframes

| # | Screen / flow | Heuristic | Problem | Sev | Fix |
|---|---------------|-----------|---------|-----|-----|
| U-14 | S-16 Create competition | 5 Error prevention | The exam open/close times are easy to get wrong, and the open time also ends payment, so a wrong time deletes unpaid registrations too early. | 3 | Block save when the order is wrong, and show a one-line **timeline** above the buttons: "Registration + payment until … → Exam … → Results" |
| U-15 | S-17 Competition page | 1 Visibility of status | The students list only changes on Refresh, so on a busy day the owner can't tell how old the numbers are. | 2 | Show **"Updated 10:42"** next to the Refresh button |
| U-16 | D-3 Release results | 5 Error prevention | Releasing results can't be undone: families see ranks at once. | 3 | Dialog says how many students and **"This can't be undone"**; scheduled releases can still be changed before their time |
| U-17 | S-17 Students table | 4 Consistency / accessibility | Paid vs unpaid shown only by colour would fail colour-blind users. | 1 | Icon + word: **✓ Paid / ○ Unpaid** |
| U-18 | S-17 Marks table | 6 Recognition over recall | A column called "Rank" can be read as an overall rank, but ranking is per level. | 2 | Header says **"Rank in L2"** and the table always filters by one level for ranks |

**Heuristics with no problems found:** 1 (mostly good: "Saved ✓", loading blocks), 3 (Cancel/Back everywhere), 6 (old → new values in D-1), 8 (screens are lean). Each of the 10 heuristics was checked. ✅ (step gate 7)

## Accessibility checklist (WCAG 2.2 AA)

WCAG is the world standard for making websites usable by people with disabilities. **AA** is the level most companies aim for.

- [ ] Text contrast at least 4.5:1 (3:1 for large text) → set in step 8 (visual guide)
- [x] Never colour alone: progress bars use "!" at 100% as well as red
- [x] Every input has a visible label (all wireframes)
- [ ] Everything works by keyboard with a visible focus outline → S-12 is keyboard-first; check the rest when built
- [ ] Error messages are linked to their field so screen readers read them → build note
- [x] Touch targets at least 44 px on the phone sign-up (S-03, S-04) → wireframes use full-width buttons
- [ ] Page still works at 200% zoom → test when built
- [x] Logo has alt text (academy name) on S-07
- [x] The S-14 graph has a table with the same data underneath, so the data doesn't depend on seeing the graph
- [ ] Headings in order (one page title, then sections) → build note

## Summary

- **1 blocker (U-01)**: unchecked answers could mark children wrong. **Accepted as a V1 risk** (D-37), revisit in V2.
- **1 major (U-02)**: missing "confirming payment" state.
- **6 minor, 5 cosmetic**: quick fixes in the wireframes.
- **Competitions (U-14 to U-18):** 2 major (wrong date order, irreversible release), 2 minor, 1 cosmetic. Fixes approved (D-58) and drawn in the wireframes.
