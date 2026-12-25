// One entry per feature module of the Markitech website (release 1).
// stories/flows/screens/entities/perms are IDs copied from the step files by build-modules.js.
module.exports = [
  {
    id: "M00", file: "AOS26-M00-foundation.md", name: "Foundation (shared by every module)",
    purpose: "Things every module relies on: the owner page frame, roles, multi-tenant safety, limit rules, the visual guide and API conventions. Build this first.",
    used: "All modules, and later the Academy and Student apps",
    screens: ["S-00"],
    extraSections: [["data", "Roles"], ["data", "Multi-tenant safety"], ["data", "Limits enforcement"]],
    api: `
**Stack (D-49):** Node.js + Express API · React website · PostgreSQL · Flutter for the Academy and Student apps (later).

**Route groups**, one per role, so a permission mistake is easy to spot:

| Prefix | Who | Login needed |
|--------|-----|--------------|
| \`/api/public/...\` | Sign-up visitors, Razorpay webhook | No |
| \`/api/owner/...\` | Markitech owner (website) | Yes, role = owner |
| \`/api/academy/...\` | Academy app (later) | Yes, role = academy |
| \`/api/student/...\` | Student app (later) | Yes, role = student |

**Shared middleware** (code that runs before every route in a group):
- \`requireRole("owner")\` checks the login token and the role.
- For academy/student routes, \`academyId\` / \`studentId\` come **from the token**, never from the request body (multi-tenant rule).

**Error format** (same everywhere, so the React app shows errors in one way):
\`\`\`json
{ "error": { "code": "LIMIT_REACHED", "message": "Student limit reached (50/50)", "field": null } }
\`\`\`

**Visual rules:** colours, type scale, spacing and buttons are in [AOS26-08-visual-guide.md](../AOS26-08-visual-guide.md). Build them once as shared React components (Button, Input, ProgressBar, Table, Dialog, EmptyState).`,
    notes: "- Shared ProgressBar: brand < 80%, warning 80–99%, danger + \"!\" at 100% (U-11).\n- Every list uses the shared EmptyState component with a \"what to do next\" message.",
  },
  {
    id: "M01", file: "AOS26-M01-owner-login.md", name: "Owner login",
    purpose: "Let the single Markitech owner log in securely and reset a forgotten password.",
    stories: ["US-01", "US-18"], flows: ["FL-02"], screens: ["S-01"], entities: ["Owner"],
    api: `
| Method | Route | Does |
|--------|-------|------|
| POST | \`/api/owner/login\` | Check email + password; after 5 wrong tries, lock 15 min (D-27) |
| POST | \`/api/owner/logout\` | End the session |
| POST | \`/api/owner/password/forgot\` | Email a reset link (valid 1 hour); always answers "if this email exists…" |
| POST | \`/api/owner/password/reset\` | Set a new password with the link's token |

Passwords are stored **hashed** (for example with bcrypt), never as plain text.`,
    depends: "M00 Foundation · an email service (provider not chosen yet)",
  },
  {
    id: "M02", file: "AOS26-M02-academy-signup.md", name: "Academy sign-up and payment",
    purpose: "Let a new academy sign up on their phone, pick a package, pay with Razorpay and get their login automatically.",
    used: "Public visitors (future academy owners)",
    stories: ["US-05"], flows: ["FL-01"], screens: ["S-03", "S-04"],
    entities: ["Academy", "Subscription", "Payment"], perms: ["Packages & add-ons: view", "Academy: create"],
    api: `
| Method | Route | Does |
|--------|-------|------|
| GET | \`/api/public/packages\` | The 3 packages + visible add-ons; 503 "sign-up closed" if any price is missing |
| POST | \`/api/public/signup/check\` | Validate the form; 409 if phone or email already registered (D-33) |
| POST | \`/api/public/signup/order\` | Save the details as *pending*, create a Razorpay order, return the order ID |
| POST | \`/api/public/razorpay/webhook\` | Razorpay calls this after payment: verify the signature, create the academy, set limits, send the login |
| GET | \`/api/public/signup/status/:orderId\` | The phone polls this while showing "Confirming your payment…" (U-02) |

**Why the webhook creates the account (not the success page):** if the phone loses internet after paying, the webhook still arrives, so nobody pays without getting an account.`,
    depends: "M00 · M05 Packages (prices) · M07 Reminders (sends the login by WhatsApp + email) · Razorpay account · WhatsApp API",
    notes: "- Usability fixes for these screens: U-02 confirming state, U-07 help link, U-09 \"Login will be sent to…\". U-06 \"Wrong number?\" is deferred (D-39).\n- Months: 1, 3, 6 or 12 (D-36). Price is locked at purchase (D-27).\n- **Blocked by pricing** until the supervisor gives package prices.",
  },
  {
    id: "M03", file: "AOS26-M03-dashboard.md", name: "Dashboard",
    purpose: "The owner's morning check: renewals pending, money this month, active academies, and the sign-up link to share.",
    stories: ["US-02", "US-03", "US-04", "US-22"], flows: ["FL-03"], screens: ["S-05"],
    api: `
| Method | Route | Does |
|--------|-------|------|
| GET | \`/api/owner/dashboard\` | Returns \`{ renewalsPending: [...], moneyThisMonth, activeAcademies }\` in one call |

The Remind button calls M07's route \`POST /api/owner/academies/:id/reminder\`.`,
    depends: "M00 · M04 Academies (data) · M06 Payments (money) · M07 Reminders (WhatsApp button)",
    notes: "- Renewals pending = plan ends within 7 days, or already expired (D-26). Expired rows first.\n- Usability fixes: U-04 \"WhatsApp\" label, U-12 today's date instead of \"Good morning\".",
  },
  {
    id: "M04", file: "AOS26-M04-academies.md", name: "Academies and limits",
    purpose: "See every academy with its limits, open one academy's details, and change its limits by hand with a logged reason.",
    stories: ["US-06", "US-07", "US-09", "US-19"], flows: ["FL-04"], screens: ["S-06", "S-07"],
    entities: ["Academy", "Subscription", "Limit override"],
    perms: ["Academy: view", "Academy: edit profile", "Academy limits: change"],
    api: `
| Method | Route | Does |
|--------|-------|------|
| GET | \`/api/owner/academies?search=&status=\` | List with usage numbers for the bars |
| GET | \`/api/owner/academies/:id\` | Detail: profile, plan, usage |
| PATCH | \`/api/owner/academies/:id/limits\` | \`{ students, assessmentsPerMonth, endDate, reason }\`; reason required; writes a Limit override row |
| GET | \`/api/owner/academies/:id/history\` | Limit changes + reminders sent (US-19) |`,
    depends: "M00 · M06 Payments (Payments tab) · M07 Reminders (History tab)",
    notes: "- Lowering a limit below current use only warns; nothing is deleted (D-34).\n- Usability fixes: U-10 \"Saving…\" state, U-11 shared progress bar.",
  },
  {
    id: "M05", file: "AOS26-M05-packages.md", name: "Packages and add-ons",
    purpose: "Manage the 3 packages and the add-on packs that academies can buy.",
    stories: ["US-08"], flows: ["FL-05"], screens: ["S-08"],
    entities: ["Package", "Add-on"], perms: ["Packages & add-ons: create/edit"],
    api: `
| Method | Route | Does |
|--------|-------|------|
| GET | \`/api/owner/packages\` | The 3 packages + all add-ons, with how many academies use each |
| PUT | \`/api/owner/packages/:id\` | Edit name, price, limits (no create/delete: always 3) |
| POST | \`/api/owner/addons\` | New add-on |
| PUT | \`/api/owner/addons/:id\` | Edit, or hide from sign-up (bought add-ons are never deleted) |`,
    depends: "M00",
    notes: "- Working names Basic / Standard / Pro (D-36). Prices parked: the sign-up page stays closed until all 3 are set.",
  },
  {
    id: "M06", file: "AOS26-M06-payments.md", name: "Payments",
    purpose: "See every Razorpay payment, month by month. No manual payments in V1 (D-31).",
    stories: ["US-03", "US-20"], screens: ["S-09"], entities: ["Payment"], perms: ["Payments: view"],
    api: `
| Method | Route | Does |
|--------|-------|------|
| GET | \`/api/owner/payments?month=2026-12\` | Payments + total for that month |
| GET | \`/api/owner/payments.csv?month=2026-12\` | CSV export (Could, US-20) |

Payments are **created only by the Razorpay webhook** (M02, and later upgrades/renewals from the Academy app). There's no route to add one by hand.

Competition fees (M10) are payments too: "what for" = competition + number of students.`,
    depends: "M00 · M02 (creates payments) · M10 (competition fees)",
  },
  {
    id: "M07", file: "AOS26-M07-reminders.md", name: "Reminders and notifications",
    purpose: "Send limit alerts, renewal reminders, expiry notices and logins by WhatsApp, email and Phone alert, automatically or with the owner's one-click button.",
    used: "System (background job) and the owner (Dashboard Remind button)",
    stories: ["US-11"], flows: ["FL-09"], entities: ["Notification log"], perms: ["Reminders: send"],
    api: `
| Method | Route / job | Does |
|--------|-------------|------|
| POST | \`/api/owner/academies/:id/reminder\` | Remind: the ready-made renewal reminder by email and Phone alert (D-88) |
| PUT | \`/api/academy/phone\` | { token }: this phone gets the academy's Phone alerts (D-88) |
| Job | daily at a fixed time (e.g. with node-cron) | Check plan end dates: 7/3/1 days before → reminder; past end date → read-only + expired message |
| Hook | after a student or assessment is created (backend) | Check usage: 80% and 100% alerts, once per trigger per period |

Failed sends are retried 3 times, then logged as "failed" (D-34).`,
    depends: "M00 · WhatsApp API (Markitech has it) · email service (not chosen yet)",
    notes: "- Message wording (templates) still to be written.\n- WhatsApp Business API usually needs templates approved in advance; check this early.",
  },
  {
    id: "M08", file: "AOS26-M08-question-bank.md", name: "Question bank",
    purpose: "Type, find, fix and delete questions for the 9 levels (pre-level to level 8), aiming for about 1000 per level.",
    stories: ["US-12", "US-13", "US-14", "US-17", "US-21"], flows: ["FL-06", "FL-07"], screens: ["S-10", "S-11"],
    entities: ["Question", "Assessment question"], perms: ["Questions: view", "Questions: create/edit/delete"],
    api: `
| Method | Route | Does |
|--------|-------|------|
| GET | \`/api/owner/levels\` | 9 levels with question counts |
| GET | \`/api/owner/levels/:level/questions?search=&type=&page=\` | Questions in a level |
| POST | \`/api/owner/questions\` | \`{ level, type, numbers, answer }\`; 409 with \`duplicateOf\` if the same question exists, unless \`force: true\` |
| PUT | \`/api/owner/questions/:id\` | Edit; sent assessments keep their copy (D-27) |
| DELETE | \`/api/owner/questions/:id\` | Remove from the bank; past results keep their copy (D-30) |

**Undo after delete (U-05):** the React app waits 10 seconds before calling DELETE; "Undo" just cancels the wait.`,
    depends: "M00. Later the Academy app's assessments copy questions from here (Assessment question).",
    notes: "- The owner types the answer; no system check in V1 (D-37, accepted risk U-01).\n- Which types each level allows: on hold until the question bank part (D-28). No type shortcuts for now (D-40).\n- Stored example: `{ \"level\": 2, \"type\": \"multiply\", \"numbers\": [34, 7], \"answer\": 238 }`; add/sub keeps the sign: `[45, 12, -8]`.",
  },
  {
    id: "M09", file: "AOS26-M09-students.md", name: "Students (view only)",
    purpose: "Search every student across all academies and view their portfolio. The owner can't edit or delete students.",
    stories: ["US-15", "US-16"], flows: ["FL-08"], screens: ["S-13", "S-14"],
    entities: ["Student", "Attempt"], perms: ["Student: view", "Results: view"],
    api: `
| Method | Route | Does |
|--------|-------|------|
| GET | \`/api/owner/students?search=&academyId=&level=&page=\` | Search by name or roll no across all academies |
| GET | \`/api/owner/students/:id\` | Details, growth data (accuracy + time per assessment), marks table |

There are **no** POST, PUT or DELETE routes under \`/api/owner/students\`. View-only is enforced by the API, not just hidden buttons.`,
    depends: "M00 · M04 (academy link). Students and attempts are created by the Academy and Student apps (later).",
    notes: "- Parent name and phone are visible to the owner (D-36).\n- Usability fix U-13: graph lines labelled \"Accuracy\" and \"Time\".\n- OQ-2 (delete vs archive) affects whether archived students show here.",
  },
  {
    id: "M10", file: "AOS26-M10-competitions.md", name: "Competitions",
    purpose: "Create competitions, follow registrations and fees, run the exam window automatically, mark and rank per level, release results when the owner decides, and print certificates in bulk (D-51).",
    used: "Owner (website), academies (register + pay, Academy app later), students (exam, Student app later), system jobs",
    stories: ["US-23", "US-24", "US-25", "US-26", "US-27", "US-28", "US-29", "US-30"],
    flows: ["FL-10", "FL-11", "FL-12", "FL-13"], screens: ["S-15", "S-16", "S-17"],
    entities: ["Competition", "Competition paper", "Registration", "Competition attempt", "Competition answer", "Certificate"],
    perms: ["Competition", "Registration", "Certificates"],
    api: `
| Method | Route / job | Does |
|--------|-------------|------|
| GET | \`/api/owner/competitions?status=&search=\` | List with seats, paid, status |
| POST | \`/api/owner/competitions\` | Create as draft |
| PUT | \`/api/owner/competitions/:id\` | Edit; rejects fee change after payments, seats below registered *(agreed, D-58)* |
| POST | \`/api/owner/competitions/:id/open\` | Check whole-hour times + at least the question count in **every** level (D-59), open registration |
| GET | \`/api/owner/competitions/:id/registrations?academyId=&level=&slot=&paid=\` | Students table with slot (S-17) |
| POST | \`/api/owner/competitions/:id/registrations/mark-paid\` | Mark chosen unpaid registrations paid by hand (D-61, ADR AOS26-0001) |
| DELETE | \`/api/owner/competitions/:id/registrations/:regId\` | Withdraw an unpaid registration (D-62) |
| GET | \`/api/owner/competitions/:id/registrations/:regId/paper\` | One student's paper, answers and ✓/✗ (D-69) |
| GET | \`/api/owner/competitions/:id/results?level=&minMarks=\` | Marks + rank in level |
| PUT | \`/api/owner/competitions/:id/release\` | \`{ at: "now" \\| "2026-12-22T18:00" }\` (D-3) |
| POST | \`/api/owner/competitions/:id/certificates\` | Same filters as results; returns one PDF (D-55 layout) |
| POST | \`/api/academy/competitions/:id/registrations\` | Academy app: register students, each with a slot; seats (total) checked in **one transaction**; allowed with an expired plan (D-64) |
| PUT | \`/api/academy/competitions/:id/registrations/:regId\` | Academy app: move to another slot, until the first slot opens (D-66) |
| DELETE | \`/api/academy/competitions/:id/registrations/:regId\` | Academy app: withdraw an unpaid registration (D-62) |
| POST | \`/api/academy/competitions/:id/pay\` | Academy app: Razorpay order for chosen unpaid registrations |
| Hook | Razorpay webhook | Mark registrations paid, send exam details: competition, date, slot, log in to the Student app (D-52, D-66) |
| Job | every minute | First slot opens → close registration, delete unpaid (no message, D-56), lock levels, draw + copy one random paper per paid student (D-67, D-68) · each slot end → auto-submit that slot · last slot end → mark + rank per level across slots · release at set time |
| API | \`/api/student/competitions/:id/...\` | Student app: only inside their own slot; load their own paper once, one question at a time, save each answer on Save & next (D-57), server timer capped at the slot end (D-66), auto-submit |`,
    depends: "M00 · M08 (questions to draw from) · M06 + Razorpay (fees) · M07 (sending exam details and messages). The Academy and Student app parts come later.",
    notes: "- Students enter with their normal Student-app login (D-52). Open: cancelling + refunds (OQ-4).\n- Every level needs at least the question count in the bank (D-59); the bank is assumed to hold ~1000 per level (D-68).\n- Competitions never count against plan limits (D-54).\n- **Load test** the exam API before the first big competition (Obsidian rule 6). Seats aren't per slot (D-66), so plan for **all** students choosing the same hour.\n- Usability fixes U-14 to U-18 approved and drawn in the wireframes (D-58).",
  },
];
