AOS26

# M05 · Packages and add-ons

> **Generated** from the step files on 2026-12-11. Hand-written parts: Purpose, API, Depends on, Notes.

## Purpose

Manage the 3 packages and the add-on packs that academies can buy.

## User stories

| ID | User story | Persona | Priority | Why this priority |
|----|------------|---------|----------|-------------------|
| US-08 | As the owner, I want to create and edit packages and add-on packs (limits + price) so that academies have something to buy. | P-1 | Must | US-05 can't work without it |

## Acceptance criteria

#### US-08 Packages
- There are exactly **3 packages**. Add-on packs give extra students or extra assessments. *(D-29)*
- Given a package is already bought by academies, when I change its price, then current academies keep their old price until renewal. *(agreed, D-27)*

## Flows

### FL-05 · Edit packages and add-on packs (P-1, US-08, D-22, D-29)

```mermaid
flowchart TD
  A[Start: S-08 Packages] --> B[See 3 packages + add-on packs]
  B --> C{Edit what?}
  C -- Package --> D[D-2: name, price, students, assessments per month, months]
  C -- Add-on --> E[D-2: name, price, extra students or extra assessments]
  C -- New add-on --> E
  D --> F{Valid?}
  E --> F
  F -- No --> F1[Show error] --> C
  F -- Yes --> G{Price changed and academies already on it?}
  G -- Yes --> G1[Note: 3 academies keep the old price until they renew] --> H[Save]
  G -- No --> H
  H --> I[Sign-up page shows the new values]
```

| Case | What the user sees | What happens next |
|------|--------------------|-------------------|
| Empty: first launch, no prices set | Packages show "Price not set", **sign-up page is closed** *(agreed, D-34)* | Owner must set prices before academies can join (pricing is still parked) |
| Try to add a 4th package | No "add package" button | Always exactly 3 (D-29) |
| Delete an add-on someone bought | "Hide from sign-up" instead of delete *(agreed, D-34)* | Academies that bought it keep it |

## Screens (wireframes)

### S-08 · Packages (US-08, D-22, D-29)

**Main action:** edit a package.

```
+----------------+-----------------------------------------------------+
|   ...          |  Packages                         [ + New add-on ]  |
| ▸ Packages     |                                                     |
|   ...          |  +-------------+ +-------------+ +-------------+    |
|                |  | BASIC       | | STANDARD    | | PRO         |    |
|                |  | ₹ ___ /mo   | | ₹ ___ /mo   | | ₹ ___ /mo   |    |
|                |  | 50 students | | 100 students| | 200 students|    |
|                |  | 10 tests/mo | | 30 tests/mo | | 60 tests/mo |    |
|                |  | 2 academies | | 3 academies | | 1 academy   |    |
|                |  | [  Edit  ]  | | [  Edit  ]  | | [  Edit  ]  |    | <- main
|                |  +-------------+ +-------------+ +-------------+    |
|                |                                                     |
|                |  Add-on packs                                       |
|                |  Name           Gives          Price   On sign-up   |
|                |  +25 students   25 students    ₹ ___   Shown [Edit] |
|                |  +10 tests      10 tests/mo    ₹ ___   Hidden [Edit]|
+----------------+-----------------------------------------------------+
```

#### D-2 · Edit package / add-on (dialog)
Fields: name, price, students, tests per month (package) **or** what it gives (add-on), and "Show on sign-up" toggle for add-ons.
If academies already use it and the price changes: "3 academies keep the old price until they renew."

| State | What shows |
|-------|-----------|
| Prices not set | Cards show "Price not set" and a banner: "Sign-up is closed until all 3 prices are set" |

## Data

| Entity | Key fields | Created by | Owned by | Lifecycle |
|--------|-----------|-----------|----------|-----------|
| **Package** (3) | name, price per month, student limit, assessments per month | Owner | Markitech | — (always 3, D-29) |
| **Add-on** | name, price, gives (extra students / extra assessments), shown on sign-up | Owner | Markitech | shown ↔ hidden (never deleted once bought, D-34) |

## Permissions

✓ = allowed · 👁 = view only · own = only their own data · — = no access

| Entity / action | Public | Student | Academy | Owner | System |
|-----------------|--------|---------|---------|-------|--------|
| Packages & add-ons: create/edit | — | — | — | ✓ | |

## API (Express, suggested)

| Method | Route | Does |
|--------|-------|------|
| GET | `/api/owner/packages` | The 3 packages + all add-ons, with how many academies use each |
| PUT | `/api/owner/packages/:id` | Edit name, price, limits (no create/delete: always 3) |
| POST | `/api/owner/addons` | New add-on |
| PUT | `/api/owner/addons/:id` | Edit, or hide from sign-up (bought add-ons are never deleted) |

## Depends on

M00

## Notes and open questions

- Working names Basic / Standard / Pro (D-36). Prices parked: the sign-up page stays closed until all 3 are set.
