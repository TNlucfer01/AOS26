AOS26

# M09 · Students (view only)

> **Generated** from the step files on 2026-12-11. Hand-written parts: Purpose, API, Depends on, Notes.

## Purpose

Search every student across all academies and view their portfolio. The owner can't edit or delete students.

## User stories

| ID | User story | Persona | Priority | Why this priority |
|----|------------|---------|----------|-------------------|
| US-15 | As the owner, I want to search all students (name, roll no) and filter by academy and level so that I can find anyone quickly. | P-1 | Must | Your answer 5 |
| US-16 | As the owner, I want a view-only student portfolio (details, performance graph, marks table) so that I can help with support questions. | P-1 | Must | No edit/delete, by design |

## Acceptance criteria

#### US-15 / US-16 Students
- No edit or delete buttons anywhere on student screens for the owner.
- Search by name or roll no returns results across all academies.

## Flows

### FL-08 · Find a student (P-1, US-15, 16)

```mermaid
flowchart TD
  A[Start: S-13 Students] --> B[Type name or roll no, and/or filter academy + level]
  B --> C{Any results?}
  C -- No --> C1[No students match. Clear filters] --> B
  C -- Yes --> D[Table: name, roll no, academy, level, last test]
  D --> E[Click a student]
  E --> F[S-14 Portfolio, view-only: details, graph, marks table]
  F --> G[Click academy name] --> H[S-07 Academy detail]
```

| Case | What the user sees | What happens next |
|------|--------------------|-------------------|
| Empty: no students in the system yet | "No students yet. They appear when academies add them" | — |
| Student has no tests yet | Graph area: "No tests yet" (not an empty chart) | — |
| Student moved academy | Two separate records (Obsidian rule) | Each shows its own academy |
| Owner looks for edit/delete | No such buttons (view-only by design) | — |

## Screens (wireframes)

### S-13 · Students (US-15)

**Main action:** find a student.

```
+----------------+-----------------------------------------------------+
|   ...          |  Students (412)                                     |
| ▸ Students     |  [ Search name or roll no...  ]                     |
|                |  Academy [All v]   Level [All v]                    |
|                |                                                     |
|                |  Name          Roll no   Academy      Level  Last test |
|                |  ------------------------------------------------------|
|                |  Asha K.       AB10042   Sri Abacus   L2     92% · 3 Dec |
|                |  Ravi M.       AB10107   Kids Math    L1     —           |
+----------------+-----------------------------------------------------+
View only: no edit or delete anywhere.
```
**Empty:** "No students yet. They appear when academies add them." **No match:** "No students match. Clear filters."

### S-14 · Student portfolio (US-16) — view-only

**Main action:** none (read only). Most important: the growth graph.

```
+----------------+-----------------------------------------------------+
|   ...          |  < Students                                         |
| ▸ Students     |  Asha K. · AB10042 · Level 2                        |
|                |  Academy: Sri Abacus (→)  Parent: S. K. · +91 9xxx  |
|                |                                                     |
|                |  Growth                                             |
|                |  100%|         •    •                               |
|                |      |    •  •                                      |
|                |   50%| •                                            |
|                |      +---------------------------- tests            |
|                |      accuracy ─── time ┄┄┄                          |
|                |                                                     |
|                |  Tests                                              |
|                |  Date     Test name       Level  Marks   Time       |
|                |  03 Dec   Monthly Dec     L2     46/50   08:12      |
|                |  02 Nov   Monthly Nov     L1     44/50   09:40      |
|                |                                                     |
|                |  Level history                                      |
|                |  Date     Change              Note                  |
|                |  05 Nov   Level 1 → Level 2   Passed level 1        |
+----------------+-----------------------------------------------------+
```
**No tests:** graph area says "No tests yet" (not an empty chart).
**Level:** the one the student sat that test at, never every level it was sent to (D-83, D-92).
**Level history:** every Level change, newest first, with its note (D-97). None: "No level changes yet".

## Data

| Entity | Key fields | Created by | Owned by | Lifecycle |
|--------|-----------|-----------|----------|-----------|
| **Student** (+ parent, same login, D-17) | Student app | Only **their own** profile, assessments, results |
| **Student** | academy, name, parent name, parent phone, WhatsApp, email (entered by the academy; parent's or academy's own, **not unique**, A-4), level, **roll no (unique across all academies)**, login | Academy | Academy (Markitech can view) | waiting approval → **active** → archived |
| **Attempt** | assessment, student, started at, submitted at, score, accuracy %, time taken | System (when the student opens it) | Student | assigned → started → submitted / auto-submitted |

## Permissions

✓ = allowed · 👁 = view only · own = only their own data · — = no access

| Entity / action | Public | Student | Academy | Owner | System |
|-----------------|--------|---------|---------|-------|--------|
| Student: view | — | self | own | 👁 all | |
| Results: view | — | self | own students | 👁 all | |

## API (Express, suggested)

| Method | Route | Does |
|--------|-------|------|
| GET | `/api/owner/students?search=&academyId=&level=&page=` | Search by name or roll no across all academies |
| GET | `/api/owner/students/:id` | Details, growth data (accuracy + time per assessment), marks table |

There are **no** POST, PUT or DELETE routes under `/api/owner/students`. View-only is enforced by the API, not just hidden buttons.

## Depends on

M00 · M04 (academy link). Students and attempts are created by the Academy and Student apps (later).

## Notes and open questions

- Parent name and phone are visible to the owner (D-36).
- Usability fix U-13: graph lines labelled "Accuracy" and "Time".
- OQ-2 (delete vs archive) affects whether archived students show here.
