AOS26

# M02 · Academy sign-up and payment

> **Generated** from the step files on 2026-12-11. Hand-written parts: Purpose, API, Depends on, Notes.

## Purpose

Let a new academy sign up on their phone, pick a package, pay with Razorpay and get their login automatically.

**Used by:** Public visitors (future academy owners)

## User stories

| ID | User story | Persona | Priority | Why this priority |
|----|------------|---------|----------|-------------------|
| US-05 | As an academy owner, I want to sign up, pick a package and add-ons, see the price and pay online so that I can start without waiting for Markitech. | P-2 | Must | D-20: the only way academies join |

## Acceptance criteria

#### US-05 Academy sign-up and payment
- Given I'm a new academy, when I fill the sign-up form (academy name, owner name, phone, WhatsApp, email, address, logo, short description) and pick one of the **3 packages** plus optional add-ons, then I see the total price before paying. *(D-29)*
- Given Razorpay confirms the payment, then the academy account is created, its limits are set, and the login is sent by WhatsApp and email within 1 minute.
- Given the payment fails or I close the page, then no account is created and I can try again.

## Flows

### FL-01 · Academy signs up and pays (P-2, US-05)

```mermaid
flowchart TD
  A[Start: academy opens the sign-up link] --> B[S-03 step 1: Academy details form]
  B --> C{All fields valid?}
  C -- No --> C1[Show error next to the field, keep what was typed] --> B
  C -- Yes --> D{Phone or email already registered?}
  D -- Yes --> D1[Already registered, log in instead + link to Academy app] --> Z1[End]
  D -- No --> E[S-03 step 2: pick 1 of 3 packages + optional add-ons]
  E --> F[Show total price]
  F --> G{Pay now?}
  G -- Back --> E
  G -- Pay --> H[Razorpay checkout]
  H --> I{Payment result}
  I -- Failed or closed --> I1[S-04 Payment didn't go through. No money taken. Try again] --> E
  I -- Success --> J[System: create academy, set limits, generate login]
  J --> K[System: send login by WhatsApp + email]
  K --> L[S-04 Success: login sent to your WhatsApp and email]
  L --> Z2[End: academy logs into the Academy app]
```

| Case | What the user sees | What happens next |
|------|--------------------|-------------------|
| Wrong input (bad phone, missing name) | Red message next to that field; nothing they typed is lost | They fix it and continue |
| Logo too big or wrong type | "Logo must be JPG or PNG, under 2 MB" *(agreed, D-34)* | They pick another file; logo is optional *(agreed, D-34)* |
| Duplicate phone/email (D-33) | "Already registered, log in instead" | Stops here: no payment taken |
| Payment fails / page closed | "Payment didn't go through. No money was taken." | Back to package step, choices kept |
| Paid, but the internet drops before S-04 shows | Nothing on screen | The account is still created, because Razorpay tells our server directly (a **webhook** = Razorpay calls our server in the background). The login still arrives by WhatsApp/email |
| WhatsApp send fails | Success page still shows | Email still goes. The system retries WhatsApp *(agreed, D-34: 3 tries)* |
| Clicks "Pay" twice | Second click does nothing while paying | Only one payment, one account |

## Screens (wireframes)

### S-03 · Academy sign-up (US-05) — phone

**Main action:** Continue → Pay.

```
Step 1 of 2                          Step 2 of 2
+------------------------------+     +------------------------------+
| ABACUS ONLINE                |     | < Back              Step 2/2 |
| Join as an academy           |     | Choose your package          |
| ●───○  Details › Package     |     | ●───●                        |
|------------------------------|     |------------------------------|
| Academy name *               |     | ( ) Basic        ₹ ___ /mo   |
| [                          ] |     |     50 students · 10 tests   |
| Owner name *                 |     | (•) Standard     ₹ ___ /mo   |
| [                          ] |     |     100 students · 30 tests  |
| Phone *                      |     | ( ) Pro          ₹ ___ /mo   |
| [ +91                      ] |     |     200 students · 60 tests  |
| WhatsApp *  [x] same as phone|     |------------------------------|
| [ +91                      ] |     | Add-ons (optional)           |
| Email *                      |     | [ ] +25 students    ₹ ___    |
| [                          ] |     | [ ] +10 tests       ₹ ___    |
| Address *                    |     |------------------------------|
| [                          ] |     | Months (1) (3) (6) (12)      |
| Short description            |     |                              |
| [                          ] |     | Total            ₹ ____      |
| Logo (optional, JPG/PNG 2MB) |     |                              |
| [ Upload logo ]              |     | [   Pay ₹ ____ securely   ]  | <- main
|                              |     |   Payments by Razorpay 🔒    |
| [        Continue        ]   |     +------------------------------+
+------------------------------+
```
*Package names, limits and prices above are **placeholders**. Pricing is still parked.*

| State | What shows |
|-------|-----------|
| Field error | Red text under that field; nothing typed is lost |
| Duplicate (D-33) | Box at top: "This phone/email is already registered. Log in to the Academy app instead." |
| Sign-up closed (no prices set, D-34) | Whole page: "Sign-up opens soon. Contact Markitech on WhatsApp." |
| Paying | Button: "Opening payment…" and disabled |

**Notes:** "WhatsApp same as phone" is ticked by default (*why:* most people use the same number, so one less box to type). The total updates as soon as anything changes.

### S-04 · Sign-up result (US-05) — phone

**Main action:** Download the Academy app.

```
Success                              Failed
+------------------------------+     +------------------------------+
|              ✓               |     |              !               |
|   Welcome, Sri Abacus!       |     |  Payment didn't go through   |
|                              |     |                              |
| Your login has been sent to: |     | No money was taken.          |
|  WhatsApp  +91 98xxx xx210   |     | Your details are saved.      |
|  Email     sr***@gmail.com   |     |                              |
|                              |     | [       Try again        ]   | <- main
| Next: get the Academy app    |     |   Need help? WhatsApp us     |
| [   Get the Academy app   ]  | <- main                            |
|                              |     +------------------------------+
| Package: Standard · 1 month  |
| Receipt sent by email        |
+------------------------------+
```

| State | What shows |
|-------|-----------|
| Confirming (U-02) | Spinner + "Confirming your payment… please don't close this page". Shown while the server waits for Razorpay's webhook, then switches to Success or Failed |

## Data

| Entity | Key fields | Created by | Owned by | Lifecycle |
|--------|-----------|-----------|----------|-----------|
| **Academy** | Academy app | Only **its own** students, assessments, results, plan; open competitions, and its own registrations and payments |
| **Academy** | name, logo, description, owner name, phone, WhatsApp, email, address, login, status | Public (sign-up) | Markitech (data), academy (day-to-day) | paying → **active** → **expired (read-only)** → active again on renewal. Expired is worked out from the plan end date each time, not stored (D-70) |
| **Subscription** | academy, package, months (1/3/6/12), add-ons, start, end, **price locked at purchase** | System (after payment) | Academy | active → ended |
| **Payment** | academy, amount, what for (new / renew / upgrade / add-on / **competition fee**: competition + registrations), Razorpay ID, status, date | System (Razorpay webhook) | Markitech | pending → paid / failed |

## Permissions

✓ = allowed · 👁 = view only · own = only their own data · — = no access

| Entity / action | Public | Student | Academy | Owner | System |
|-----------------|--------|---------|---------|-------|--------|
| Packages & add-ons: view | ✓ (sign-up) | — | ✓ (upgrade) | ✓ | |
| Academy: create | ✓ (by paying) | — | — | — | ✓ |

## API (Express, suggested)

| Method | Route | Does |
|--------|-------|------|
| GET | `/api/public/packages` | The 3 packages + visible add-ons; 503 "sign-up closed" if any price is missing |
| POST | `/api/public/signup/check` | Validate the form; 409 if phone or email already registered (D-33) |
| POST | `/api/public/signup/order` | Save the details as *pending*, create a Razorpay order, return the order ID |
| POST | `/api/public/razorpay/webhook` | Razorpay calls this after payment: verify the signature, create the academy, set limits, send the login |
| GET | `/api/public/signup/status/:orderId` | The phone polls this while showing "Confirming your payment…" (U-02) |

**Why the webhook creates the account (not the success page):** if the phone loses internet after paying, the webhook still arrives, so nobody pays without getting an account.

## Depends on

M00 · M05 Packages (prices) · M07 Reminders (sends the login by WhatsApp + email) · Razorpay account · WhatsApp API

## Notes and open questions

- Usability fixes for these screens: U-02 confirming state, U-07 help link, U-09 "Login will be sent to…". U-06 "Wrong number?" is deferred (D-39).
- Months: 1, 3, 6 or 12 (D-36). Price is locked at purchase (D-27).
- **Blocked by pricing** until the supervisor gives package prices.
