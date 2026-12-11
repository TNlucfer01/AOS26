AOS26

# M00 · Foundation (shared by every module)

> **Generated** from the step files on 2026-12-11. Hand-written parts: Purpose, API, Depends on, Notes.

## Purpose

Things every module relies on: the owner page frame, roles, multi-tenant safety, limit rules, the visual guide and API conventions. Build this first.

**Used by:** All modules, and later the Academy and Student apps

## Roles (who uses the system)

| Role | App | Sees |
|------|-----|------|
| **Owner** (Markitech) | Website | Everything, across all academies |
| **Academy** | Academy app | Only **its own** students, assessments, results, plan; open competitions, and its own registrations and payments |
| **Student** (+ parent, same login, D-17) | Student app | Only **their own** profile, assessments, results |
| **Public** | Sign-up page | Packages and prices only; can create a new academy by paying |
| **System** | Background jobs | Sends reminders, marks answers, enforces limits |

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

## Screens (wireframes)

### S-00 · Owner shell (shared layout)

**Purpose:** the same frame on every owner page, so the owner never gets lost.

```
+----------------------------------------------------------------------+
| ABACUS ONLINE · Markitech                         Owner ▾  [Log out] |
|----------------+-----------------------------------------------------|
| ▸ Dashboard    |  Page title                     [ Page main action ] |
|   Academies    |                                                     |
|   Packages     |  ...page content...                                 |
|   Payments     |                                                     |
|   Question bank|                                                     |
|   Students     |                                                     |
|   Competitions |                                                     |
|                |                                                     |
|                |                                                     |
+----------------+-----------------------------------------------------+
```
**Notes:** the current page is marked `▸`. Competitions is part of release 1 (D-51). The main action always sits **top-right** of the page, so the eye learns where to look.

## API (Express, suggested)

**Stack (D-49):** Node.js + Express API · React website · PostgreSQL · Flutter for the Academy and Student apps (later).

**Route groups**, one per role, so a permission mistake is easy to spot:

| Prefix | Who | Login needed |
|--------|-----|--------------|
| `/api/public/...` | Sign-up visitors, Razorpay webhook | No |
| `/api/owner/...` | Markitech owner (website) | Yes, role = owner |
| `/api/academy/...` | Academy app (later) | Yes, role = academy |
| `/api/student/...` | Student app (later) | Yes, role = student |

**Shared middleware** (code that runs before every route in a group):
- `requireRole("owner")` checks the login token and the role.
- For academy/student routes, `academyId` / `studentId` come **from the token**, never from the request body (multi-tenant rule).

**Error format** (same everywhere, so the React app shows errors in one way):
```json
{ "error": { "code": "LIMIT_REACHED", "message": "Student limit reached (50/50)", "field": null } }
```

**Visual rules:** colours, type scale, spacing and buttons are in [AOS26-08-visual-guide.md](../AOS26-08-visual-guide.md). Build them once as shared React components (Button, Input, ProgressBar, Table, Dialog, EmptyState).

## Notes and open questions

- Shared ProgressBar: brand < 80%, warning 80–99%, danger + "!" at 100% (U-11).
- Every list uses the shared EmptyState component with a "what to do next" message.
