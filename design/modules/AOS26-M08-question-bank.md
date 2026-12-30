AOS26

# M08 · Question bank

> **Generated** from the step files on 2026-12-11. Hand-written parts: Purpose, API, Depends on, Notes.

## Purpose

Type, find, fix and delete questions for the 9 levels (pre-level to level 8), aiming for about 1000 per level.

## User stories

| ID | User story | Persona | Priority | Why this priority |
|----|------------|---------|----------|-------------------|
| US-12 | As the owner, I want to see all 9 levels with their question count so that I know which level needs more questions. | P-1 | Must | Tracks the 1000-per-level target |
| US-13 | As the owner, I want to add a question fast (type, numbers, answer, "save and add next") so that typing ~9,000 questions is realistic. | P-1 | Must | D-19, A-12 |
| US-14 | As the owner, I want to edit or delete a question so that I can fix typing mistakes. | P-1 | Must | Hand typing guarantees typos (D-23) |
| US-17 | As the owner, I want to search and filter questions inside a level so that I can find one to fix. | P-1 | Should | Workaround: scroll/sort |
| US-21 | As the owner, I want to import/export questions with Excel so that bulk entry is faster. | P-1 | Could | Notes say "future" |

## Acceptance criteria

#### US-12 / US-13 / US-14 Question bank
- Given I'm adding questions for a level, when I press Enter on the answer, then the question saves and a new empty form appears with the same type selected.
- Given a question is used in an assessment that was already sent, when I edit it, then the sent assessment keeps the **old version**. *(agreed, D-27. Why: changing a question after students answered it would change their marks)*
- Given I delete a question, then it's removed from the bank and never picked for new assessments, but past results still show it exactly as the student saw it. *(D-30)*
- Which types each level can hold: **on hold** until the question bank part (D-28).

## Flows

### FL-06 · Add questions fast (P-1, US-12, 13, D-19, D-23, D-28)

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

### FL-07 · Fix or delete a question (P-1, US-14, 17, D-27, D-30)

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

## Screens (wireframes)

### S-10 · Question bank (US-12)

**Main action:** open a level that needs questions.

```
+----------------+-----------------------------------------------------+
|   ...          |  Question bank                                      |
| ▸ Question bank|  Goal: 1000 per level                               |
|   ...          |                                                     |
|                |  Level        Questions   Progress                  |
|                |  ---------------------------------------------------|
|                |  Pre-level    1000 ✓      ▓▓▓▓▓▓▓▓▓▓                |
|                |  Level 1       640        ▓▓▓▓▓▓░░░░                |
|                |  Level 2       210        ▓▓░░░░░░░░                |
|                |  Level 3         0        ░░░░░░░░░░  [Start]       |
|                |  ...                                                |
|                |  Level 8         0        ░░░░░░░░░░  [Start]       |
|                |                                                     |
|                |  Total: 1,850 of 9,000                              |
+----------------+-----------------------------------------------------+
```
**Notes:** click any row → S-11. The total line shows overall progress towards A-12 (~9,000 questions).

### S-11 · Level questions + S-12 Add / edit question (US-13, 14, 17)

**Main action:** add questions fast. S-12 is a **panel at the top** of S-11, not a separate page. *Why:* you see the list grow while typing, and never wait for a page to load.

```
+----------------+-----------------------------------------------------+
|   ...          |  < Question bank   Level 2 · 210 questions          |
| ▸ Question bank|                                                     |
|   ...          |  +- Add question ----------------------------------+|
|                |  | Type ( ) Add/Sub  (•) Multiply  ( ) Divide      ||
|                |  | Numbers  [ 34 ] [ x ] [ 7 ]  [+ row]            ||
|                |  | Answer   [ 238 ]                                ||
|                |  |            Enter = save & next · Esc = close    ||  <- main
|                |  |   Saved ✓ (#211)                                ||
|                |  +-------------------------------------------------+|
|                |                                                     |
|                |  [ Search numbers or answer...  ]  Type [All v]     |
|                |  #     Question            Answer  Type             |
|                |  211   34 × 7              238     Multiply  ✎ 🗑   |
|                |  210   45 + 12 − 8          49     Add/Sub   ✎ 🗑   |
|                |  209   96 ÷ 4               24     Divide    ✎ 🗑   |
+----------------+-----------------------------------------------------+
Add/Sub numbers go in rows (each row can be + or −), e.g.:  [ 45 ] [+ 12 ] [− 8 ]  [+ row]
```

| State | What shows |
|-------|-----------|
| Empty level | "No questions yet in Level 3. Add the first one" (panel already open) |
| Bad answer | Answer box red: "Answer must be a number" |
| Duplicate (D-34) | "This looks like #212, save anyway?  [Save] [Cancel]" |
| Save failed | "Not saved, check connection". Input kept |
| Edit (✎) | The panel fills with that question; button reads "Save changes" |
| Delete (🗑) | Confirm: "Delete this question? Past results still show it." (D-30) |

**Keyboard:** Tab moves box to box, Enter saves, the type stays selected, the cursor jumps back to the first number.

**Questions to check (D-94):** a card above the list, only when there are some: the questions at least half of the students got wrong or skipped, with how many tried them, and Edit.

## Data

| Entity | Key fields | Created by | Owned by | Lifecycle |
|--------|-----------|-----------|----------|-----------|
| **Question** | level, type (add/sub, multiply, divide), numbers, answer (typed, D-37) | Owner | Markitech | active → deleted (D-30) |
| **Assessment question** (a **copy**) | assessment, **level** (one paper per level, D-47), position, type, numbers, answer, copied from question ID | System (on send) | Academy | fixed forever. This copy is why D-27 and D-30 work |

## Permissions

✓ = allowed · 👁 = view only · own = only their own data · — = no access

| Entity / action | Public | Student | Academy | Owner | System |
|-----------------|--------|---------|---------|-------|--------|
| Questions: view | — | only inside their own attempt | **— (D-46)** | ✓ | |
| Questions: create/edit/delete | — | — | — | ✓ | |

## API (Express, suggested)

| Method | Route | Does |
|--------|-------|------|
| GET | `/api/owner/levels` | 9 levels with question counts |
| GET | `/api/owner/levels/:level/questions?search=&type=&page=` | Questions in a level |
| POST | `/api/owner/questions` | `{ level, type, numbers, answer }`; 409 with `duplicateOf` if the same question exists, unless `force: true` |
| PUT | `/api/owner/questions/:id` | Edit; sent assessments keep their copy (D-27) |
| DELETE | `/api/owner/questions/:id` | Remove from the bank; past results keep their copy (D-30) |

**Undo after delete (U-05):** the React app waits 10 seconds before calling DELETE; "Undo" just cancels the wait.

## Depends on

M00. Later the Academy app's assessments copy questions from here (Assessment question).

## Notes and open questions

- The owner types the answer; no system check in V1 (D-37, accepted risk U-01).
- Which types each level allows: on hold until the question bank part (D-28). No type shortcuts for now (D-40).
- Stored example: `{ "level": 2, "type": "multiply", "numbers": [34, 7], "answer": 238 }`; add/sub keeps the sign: `[45, 12, -8]`.
