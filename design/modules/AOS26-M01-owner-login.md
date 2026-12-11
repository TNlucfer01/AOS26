AOS26

# M01 · Owner login

> **Generated** from the step files on 2026-12-11. Hand-written parts: Purpose, API, Depends on, Notes.

## Purpose

Let the single Markitech owner log in securely and reset a forgotten password.

## User stories

| ID | User story | Persona | Priority | Why this priority |
|----|------------|---------|----------|-------------------|
| US-01 | As the owner, I want to log in securely so that only I can control the platform. | P-1 | Must | Everything sits behind it |
| US-18 | As the owner, I want to reset my password by email so that I'm not locked out. | P-1 | Should | Workaround: reset in the database |

## Acceptance criteria

#### US-01 Login
- Given a wrong password, when I try 5 times, then login is paused for 15 minutes. *(agreed, D-27)*

## Flows

### FL-02 · Owner logs in (P-1, US-01, US-18)

```mermaid
flowchart TD
  A[Start: S-01 Login] --> B{Correct email + password?}
  B -- Yes --> C[S-05 Dashboard or the page they were trying to open]
  B -- No --> D{5th wrong try?}
  D -- No --> D1[Wrong email or password] --> A
  D -- Yes --> D2[Too many tries. Try again in 15 minutes] --> A
  A --> E[Forgot password?]
  E --> F[S-02 enter email]
  F --> G[Reset link sent if the email exists]
  G --> H[Set new password] --> A
```

| Case | What the user sees | What happens next |
|------|--------------------|-------------------|
| Wrong password | "Wrong email or password" (doesn't say which, so attackers can't guess) | Try again |
| 5 wrong tries (D-27) | "Try again in 15 minutes" | Locked for 15 min |
| Session expired while working | Sent to S-01 | After login, returns to the same page |
| Reset link used twice or older than 1 hour *(agreed, D-34)* | "This link has expired" | Ask for a new one |

## Screens (wireframes)

### S-01 · Owner login (US-01)

**Main action:** Log in.

```
+----------------------------------------------------------------------+
|                                                                      |
|                        ABACUS ONLINE · Markitech                     |
|                                                                      |
|                   +------------------------------+                   |
|                   | Email                        |                   |
|                   | [ owner@markitech.in       ] |                   |
|                   | Password                     |                   |
|                   | [ ••••••••              👁 ] |                   |
|                   |                              |                   |
|                   | [         Log in          ]  |  <- main action   |
|                   |        Forgot password?      |                   |
|                   +------------------------------+                   |
+----------------------------------------------------------------------+
```

| State | What shows |
|-------|-----------|
| Error | Red line above the button: "Wrong email or password" |
| Locked (D-27) | "Too many tries. Try again in 15 minutes." Button disabled with countdown |
| Loading | Button says "Logging in…" and can't be clicked twice |

**S-02 Forgot password** reuses this box: one email field + `[ Send reset link ]`, then "If this email exists, a link is on its way (valid 1 hour)."

## Data

| Entity | Key fields | Created by | Owned by | Lifecycle |
|--------|-----------|-----------|----------|-----------|
| **Owner** (Markitech) | Website | Everything, across all academies |
| **Owner** | email, password (hashed) | Set up once | Markitech | — |

## API (Express, suggested)

| Method | Route | Does |
|--------|-------|------|
| POST | `/api/owner/login` | Check email + password; after 5 wrong tries, lock 15 min (D-27) |
| POST | `/api/owner/logout` | End the session |
| POST | `/api/owner/password/forgot` | Email a reset link (valid 1 hour); always answers "if this email exists…" |
| POST | `/api/owner/password/reset` | Set a new password with the link's token |

Passwords are stored **hashed** (for example with bcrypt), never as plain text.

## Depends on

M00 Foundation · an email service (provider not chosen yet)
