AOS26

# Modules: Markitech website, release 1

> **Why modules:** each feature lives in **one file** with everything needed to build it: stories, acceptance criteria, flow, wireframes, data, permissions and API. One developer can take one module, and the Academy and Student apps can later be added as new modules without touching these.

**Stack (D-49):** Node.js + Express · React · PostgreSQL (Flutter for the apps later).

## Module list

| Module | Feature | Screens | Stories |
|--------|---------|---------|---------|
| [M00](AOS26-M00-foundation.md) | Foundation: shell, roles, multi-tenant rules, API conventions, shared components | S-00 | — |
| [M01](AOS26-M01-owner-login.md) | Owner login | S-01, S-02 | US-01, 18 |
| [M02](AOS26-M02-academy-signup.md) | Academy sign-up and payment | S-03, S-04 | US-05 |
| [M03](AOS26-M03-dashboard.md) | Dashboard | S-05 | US-02, 03, 04, 22 |
| [M04](AOS26-M04-academies.md) | Academies and limits | S-06, S-07, D-1 | US-06, 07, 09, 19 |
| [M05](AOS26-M05-packages.md) | Packages and add-ons | S-08, D-2 | US-08 |
| [M06](AOS26-M06-payments.md) | Payments (Razorpay only) | S-09 | US-03, 20 |
| [M07](AOS26-M07-reminders.md) | Reminders and notifications | (none: background) | US-11 |
| [M08](AOS26-M08-question-bank.md) | Question bank | S-10, S-11, S-12 | US-12, 13, 14, 17, 21 |
| [M09](AOS26-M09-students.md) | Students (view only) | S-13, S-14 | US-15, 16 |
| [M10](AOS26-M10-competitions.md) | Competitions (D-51) | S-15, S-16, S-17, D-3 | US-23 to 30 |

Every user story (US-01 to US-30) and every screen is in at least one module (checked by script).

## Dependencies

An arrow `A --> B` means "A needs B to work".

```mermaid
flowchart LR
  M01[M01 Login] --> M00[M00 Foundation]
  M08[M08 Question bank] --> M00
  M05[M05 Packages] --> M00
  M07[M07 Reminders] --> M00
  M02[M02 Sign-up] --> M05
  M02 --> M07
  M06[M06 Payments] --> M02
  M04[M04 Academies] --> M06
  M04 --> M07
  M03[M03 Dashboard] --> M04
  M03 --> M06
  M09[M09 Students] --> M04
  M10[M10 Competitions] --> M08
  M10 --> M06
  M10 --> M07
```

## Suggested build order

| # | Module | Why this order |
|---|--------|----------------|
| 1 | M00 Foundation | Everything uses it |
| 2 | M01 Login | Needed to reach any owner page |
| 3 | **M08 Question bank** | Has no other dependencies, and typing ~9,000 questions takes about 50 hours (A-12), so the owner should start **as early as possible** |
| 4 | M05 Packages | Sign-up needs prices |
| 5 | M07 Reminders | Sign-up sends the login through it |
| 6 | M02 Sign-up and payment | First real academies can join |
| 7 | M06 Payments | Shows what M02 created |
| 8 | M04 Academies | Needs payments and reminders for its tabs |
| 9 | M03 Dashboard | Summarises M04 + M06 + M07, so it comes last |
| 10 | M09 Students | Only useful once the Academy app creates students |
| 11 | M10 Competitions | Needs questions (M08), payments (M06) and messages (M07); also needs the Academy and Student app parts for registration and the exam |

## How to keep modules up to date

The modules are **generated** from the step files (`AOS26-03` to `AOS26-09`) by `design/tools/build-modules.js`.

1. Change the **step file** (for example, a new rule in `AOS26-05-flows.md`).
2. If you add a new story, screen or flow, add its ID to the right module in `design/tools/modules-config.js`.
3. Regenerate from the project folder:
   ```bash
   node design/tools/build-modules.js design
   ```

*Why this way:* if people edited the modules directly, the step files and modules would slowly say different things. With one source and a generator, they always match.
