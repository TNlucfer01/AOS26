AOS26

# Developer set-up: run it on your PC, then put it online

This guide covers module M00 (Foundation): the Express API in `back/`, the
React website in `front/`, the database tables, and hosting on Render with the
database on Supabase.

## 1. How the pieces fit

```
 Browser ──> aos26-web (Render static site, React)
               │  /api/* is passed on to the API (same address, so the login cookie works)
               ▼
             aos26-api (Render web service, Express on Node 22)
               │  one database user, through Supabase's Session pooler
               ▼
             Supabase Postgres, schema "aos26"
```

- **Supabase is only the database host.** Login is done by our own Express code
  (bcrypt password hashes and a signed token in a cookie), not Supabase Auth.
- **All our tables live in the `aos26` schema**, not `public`. Why: it keeps
  them apart from anything else in the same Supabase project, and Supabase's
  automatic public API only looks at `public`, so our tables are not exposed
  through it.

### Who can see what (authorization)

| Role | Logs in with | Can use | Sees |
|------|-------------|---------|------|
| owner (Markitech) | email + password (M01) | `/api/owner/*` | everything |
| academy | username + password (Academy app) | `/api/academy/*` | only rows with its own `academy_id` |
| student | username + password (Student app) | `/api/student/*` | only their own exams and results |

- The login token holds the role and the academy or student ID. Routes read
  those **only from the token**, never from the request, so nobody can ask for
  another academy's data by changing a number.
- Every academy-owned table has an `academy_id` column, and every academy query
  filters by it.
- A token made before the owner's last password change is refused, so a
  password reset logs out every old session (`owners.password_changed_at`).
- `/api/public` is for the Razorpay webhook only. **There is no public sign-up
  page:** the owner adds each academy with "Add academy" (M04) and marks the
  payment as paid by hand (`payments.method = 'manual'`). Razorpay payments
  (`method = 'razorpay'`) stay possible too, because whether renewals,
  add-ons and competition fees are paid online is still being decided.

## 2. Run it on your PC (Windows)

You need **Node 22** and **PostgreSQL** (or a Supabase project, see step 3).

```powershell
# In PowerShell or Git Bash, in the repo folder
npm run setup
copy back\.env.example back\.env          # Git Bash: cp back/.env.example back/.env
```

Fill in `back/.env`:

| Name | What to put |
|------|------------|
| `DATABASE_URL` | Local: `postgresql://postgres:<password>@localhost:5432/aos26`. Supabase: the Session pooler string (step 3) |
| `DATABASE_SSL` | `false` for a local Postgres, `true` for Supabase |
| `JWT_SECRET` | A long random text. Make one with `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"` |
| `CORS_ORIGIN` | `http://localhost:5173` |
| `APP_URL` | `http://localhost:5173` (the website address, used in the reset link) |
| `MAIL_PROVIDER` | `log` (see "Login and password reset" below) |
| `OWNER_NAME`, `OWNER_EMAIL`, `OWNER_PASSWORD` | The first owner login, used once by the seed (password 10+ characters) |

Then:

```powershell
npm run db:migrate   # creates the aos26 schema and all tables (safe to run again)
npm run db:seed      # adds the owner and the 3 packages (no prices yet)
npm run dev          # API on :4000, website on :5173
```

Open http://localhost:5173. The Dashboard's **System check** card should show
API and Database as Connected. http://localhost:5173/components shows every
Figma component.

Other commands: `npm test` (API + frontend unit tests), `npm run test:front` (frontend model/helper unit tests), `npm run lint` (finds code mistakes with zero warnings allowed), `npm run format` / `npm run format:check` (Prettier), `npm run setup:worktree` (links `node_modules` into a git worktree on Windows), and `npm run build` (builds the website).
GitHub runs lint, formatting, docs/module checks, API + Postgres DB tests, frontend unit tests, build, and the browser test on every push (`.github/workflows/AOS26-checks.yml`).
`npm run test:browser` builds the website, then logs in and opens every owner page once in your installed Chrome, on an in-memory demo database (never Supabase). It needs no extra package. It checks that pages load, not that buttons work: click through those by hand.

### Real-database tests

`npm test` skips the `back/src/__tests__/db-*.test.js` files unless `AOS26_DB_TEST=1` is set. You can run them against an in-memory PGlite database locally (`npm run test:db`) or against a **throwaway local Postgres database, never Supabase** (they add test rows). In Git Bash, from `back/`:

```bash
AOS26_DB_TEST=1 DATABASE_SSL=false \
DATABASE_URL="postgresql://postgres:<password>@localhost:5433/aos26dev" \
node --test src/__tests__/db-*.test.js
```

Run `npm run db:migrate` against that database first so all tables exist.

### Demo data for usability tests

`npm run db:seed-demo` fills the database with a demo you can click through:
7 academies (one for every status filter), about 100 students, assessments with
results, a year of payments, messages and 4 competitions (draft, registration
open, marked, results released). Dates are worked out from today, so it always
looks current.

```bash
npm run db:seed              # an owner first
npm run db:seed-questions    # the question bank (the demo copies its questions)
npm run db:seed-demo         # stops if there are already academies, competitions or add-ons
npm run db:seed-demo -- --reset   # DELETES all academies, students, payments and competitions, then loads the demo
```

- `--reset` keeps owners, the question bank and reminder settings. It sets the
  Basic, Standard and Pro packages to demo prices and deletes any other package.
- Every demo login (academies use their email, students their roll number)
  uses the password in `DEMO_PASSWORD`, or `DemoPass123!` if it isn't set.
- Demo emails are `@example.com` and phone numbers start with `90000` or `91000`.
- `npm run db:student-passwords` counts the active students who can get the
  password made from their details (D-89); add `-- --yes` to change them. They
  are logged out on every phone, and their `DEMO_PASSWORD` stops working.
- Ask before running `--reset` on Supabase: it replaces the live data.

The seeder's own test deletes data too, so it has an extra switch and runs alone:

```bash
AOS26_DB_TEST=1 AOS26_DEMO_TEST=1 DATABASE_SSL=false \
DATABASE_URL="postgresql://postgres:<password>@localhost:5433/aos26dev" \
node --test src/__tests__/db-seed-demo.test.js
```

**Never commit `.env` files.** They hold passwords; `.gitignore` already skips them.

## 3. Database on Supabase

1. In Supabase, pick the project (a new free project, or an existing one; our
   tables stay in their own `aos26` schema either way).
2. Project → **Connect** → copy the **Session pooler** connection string
   (port 5432). Why not the "Direct connection": it only works over IPv6, and
   Render can't reach IPv6 addresses. Why not "Transaction pooler": our code
   sets the schema once per connection, which needs Session mode.
3. Put that string in `back/.env` as `DATABASE_URL` (with your database
   password in it), set `DATABASE_SSL=true`, and run `npm run db:migrate` and
   `npm run db:seed` from your PC.

## 4. Put it online with Render

`render.yaml` describes both services:

- **aos26-api**: Node web service, free plan, Singapore region, health check
  `/api/health`.
- **aos26-web**: static site built from `front/`, passes `/api/*` on to the API.

Steps:

1. Render → **New** → **Blueprint** → pick this repository → **Apply**.
2. Render asks for `DATABASE_URL`: paste the Supabase Session pooler string.
   `JWT_SECRET` is made for you.
3. When both are live, open the website address. If Render gave the API a
   different address than `aos26-api.onrender.com`, update the `/api/*` rule in
   `render.yaml` and the `CORS_ORIGIN` value.

Good to know about the free plan: the API goes to sleep after about 15 minutes
with no visits, and the first visit after that takes up to a minute to wake it.

Migrations **run on every deploy and restart** (since 12 Dec 2026): the API's
start command is `npm run db:migrate && npm start`. Why it's safe:
- Migrations already applied are skipped, so a normal restart does nothing.
- Each file runs in a transaction: a failed one is undone completely.
- If one fails, `&&` stops the API from starting, so the new deploy fails its
  health check and Render keeps the **old version** serving. Check the deploy
  Logs, fix the SQL in a new commit, and push again.

(Why not Render's `preDeployCommand`: it needs a paid plan.) You can still run
`npm run db:migrate` from your PC against the Supabase string to test a
migration before pushing.

## 5. Login and password reset (M01)

- Open the website: you get the login page. Log in with the owner email and
  password from the seed. Log out is at the bottom of the menu.
- Five wrong passwords in a row lock the login for 15 minutes.
- **Forgot password:** the owner types the email, and a reset link is
  "emailed". The email provider isn't chosen yet, so for now
  `MAIL_PROVIDER=log` **prints the email in the API's log** instead of sending
  it. On your PC it shows in the terminal running `npm run dev`; on Render, in
  the API service's Logs page. Copy the link from there.
- A reset link works once and only for 15 minutes. Why once: it is signed
  with the owner's current password hash, so it stops working as soon as the
  password changes. No table of tokens is needed.
- Setting a new password logs the owner out everywhere
  (`owners.password_changed_at`).
- To really send emails, set `MAIL_PROVIDER=smtp`, `MAIL_FROM` and the `SMTP_`
  settings on Render's Environment page. The free plan blocks ports 25, 465 and 587,
  so Gmail times out there. Brevo's server (`smtp-relay.brevo.com`) works on port 2525.

### Sending email through the .NET app

Render's free plan blocks SMTP, so the API can hand each email to the .NET app
over HTTPS, and that app sends it over SMTP.

1. Add this to the .NET app's `Program.cs` (ASP.NET Core 6 or newer), before `app.Run()`:

   ```csharp
   app.MapPost("/send-email", async (HttpRequest request, MailRequest mail, IConfiguration config) =>
   {
       // Only our API knows this key. Without it, anyone could send spam from here.
       var expected = System.Text.Encoding.UTF8.GetBytes(config["MAIL_RELAY_KEY"] ?? "");
       var given = System.Text.Encoding.UTF8.GetBytes(request.Headers["x-mail-key"].ToString());
       if (expected.Length == 0 ||
           !System.Security.Cryptography.CryptographicOperations.FixedTimeEquals(expected, given))
           return Results.Unauthorized();

       try
       {
           using var smtp = new System.Net.Mail.SmtpClient(config["SMTP_HOST"], 587)
           {
               EnableSsl = true,
               Credentials = new System.Net.NetworkCredential(config["SMTP_USER"], config["SMTP_PASS"]),
           };
           using var message = new System.Net.Mail.MailMessage(
               config["MAIL_FROM"]!, mail.To, mail.Subject, mail.Text);
           await smtp.SendMailAsync(message);
           return Results.Ok();
       }
       catch (Exception ex)
       {
           // Our message log shows this reason. Don't log mail.Text: it can hold a password.
           return Results.Json(new { message = ex.Message }, statusCode: 502);
       }
   });
   ```

   And at the very bottom of the file, after `app.Run()`:

   ```csharp
   record MailRequest(string To, string Subject, string Text);
   ```

2. In the .NET app's environment, set `MAIL_RELAY_KEY`, `SMTP_HOST`, `SMTP_USER`,
   `SMTP_PASS` and `MAIL_FROM`. For Gmail, the host is `smtp.gmail.com`, the
   password is an App Password, and `MAIL_FROM` is the same address as `SMTP_USER`.
3. On Render, set `MAIL_PROVIDER=relay`, `MAIL_RELAY_URL=https://<their app>/send-email`
   and the same `MAIL_RELAY_KEY`. Make the key with
   `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`.

## 6. Packages and assessment credits (M05)

- The Packages page shows the 3 packages and the add-ons as data tables.
  The owner edits a package's name, price per month, student limit and
  assessment credits per month, and adds, edits or hides add-ons.
- **Credits** (agreed on the 11 Dec call): each academy has one pool of
  credits. Each student who takes an assessment uses 1 credit, so an
  assessment taken by 20 students uses 20. Credits last the whole plan and
  end with it; unused ones don't carry over. A top-up add-on gives more.
- **Assumption to check:** a plan of N months gets N times the package's
  monthly credits, all at the start. (`academies.credits_total` is the pool,
  `academies.credits_used` is what's gone, and `subscriptions.credits_granted`
  records what each plan gave.)
- Changing a price doesn't change what academies already paid: each plan
  keeps its own copy of the price until the academy renews (D-27). The page
  says how many academies that is.
- Add-ons are never deleted once made (D-34). Untick "Offered" to hide one.
- Migration `004_assessment_credits.sql` renames the old "assessments per
  month" columns to credits. Run `npm run db:migrate` to add it (it adds
  005 too).

## 7. Academies (M04)

- There is no public sign-up. **Add academy** takes the academy's details and
  its first payment. Phone and email must be new: two academies can't share
  one (D-33). Phones are stored as 10 digits, emails in lower case.
- **First payment, marked by hand:** the owner takes the money (cash, UPI,
  bank) and records the package, plan length (1, 3, 6 or 12 months), amount
  received, date paid and an optional reference. That starts the plan: the
  limits and credit pool are set, and the academy's login is made.
- **"Not paid yet"** adds the academy with no plan and no login. **Mark as
  paid** in the Academies table records the payment later.
- **The login** is the academy's email and a random 12-letter password. The
  owner sees the password once, on screen, to pass on; only its hash is
  stored. It is also emailed, but with `MAIL_PROVIDER=log` the email is only
  printed to the log, with the password hidden.
- **Edit academy** changes the contact details only. Limits will change from
  the academy's page with a reason, so every change is logged (D-24).
- The table shows students and credits as bars (amber at 80%, red at
  100%) and filters by Active, Expiring in 7 days, Expired and Not paid yet.
  An academy counts as expired as soon as its plan end passes (D-26).
- **Academy page** (click a name): contact details, an expired banner,
  and two tabs. **Overview** shows bars for students and credits used
  against the plan, plus package, plan end and assessments run.
  **Assessments** is a data table of every assessment the academy has run
  (name, date, students who took it, average mark, open or closed). Click
  one to see the students who wrote it: name, marks and time taken.
- Who made each assessment is stored (`assessments.created_by`, migration
  005) but not shown: it's kept for a later Reports tab.
- Each student's answers and time per question are already stored
  (`answers` table). The screen that shows them is version 2.
- Payments and History tabs, and Change limits with a reason, come next.

## 8. Where things are

Both folders follow the layout of the team's Abacus repo, so moving between
the two projects feels the same. A request travels
`routes/` -> `controllers/` -> `services/` and `models/` -> the database.

**API (`back/`)**

| Path | What it is |
|------|-----------|
| `back/src/index.js` | Starts the server |
| `back/src/app.js` | Builds the Express app: security headers, CORS, routes, errors |
| `back/src/config/` | `env.js` (settings from `.env`) and `db.js` (the Postgres pool) |
| `back/src/routes/index.js` | Every route, and the four route groups with their role checks |
| `back/src/routes/*.routes.js` | Which URL goes to which controller function |
| `back/src/controllers/auth.controller.js` | Login, logout, "who am I", forgot and reset password |
| `back/src/controllers/academy.controller.js` | Academies: list, Add academy, Edit academy, first payment, Assessments tab |
| `back/src/controllers/package.controller.js` | Packages and add-ons, with the input checks |
| `back/src/models/` | The SQL, one file per table group (owner, academy, assessment, package, credit history, message log) |
| `back/src/services/` | Passwords, session checks, sending email (for now: prints it to the log) |
| `back/src/middlewares/auth.js` | Reads and checks the login token, and the role check |
| `back/src/middlewares/errorHandler.js` | Turns every error into the shared format |
| `back/src/utils/` | `httpError.js` (AppError), `validate.js` (input checks), `migrateDb.js`, `seedOwner.js` |
| `back/src/__tests__/` | The API tests (`npm test`) |
| `back/migrations/` | The SQL files, applied in order by `npm run db:migrate` |

**Website (`front/`)**

| Path | What it is |
|------|-----------|
| `front/src/main.jsx` | Starts the website |
| `front/src/App.jsx` | Every page and its address |
| `front/src/api/client.js` | Calls the API and reads its errors |
| `front/src/context/` | Asks the API who is logged in on every load (`useAuth`) |
| `front/src/components/` | The owner shell: sidebar, top bar, page header, logo (S-00) |
| `front/src/components/ui/` | The Figma components in React (buttons, fields, tables...) |
| `front/src/pages/LoginPage.jsx` | Login and forgot password screens |
| `front/src/pages/dashboard/` | Dashboard |
| `front/src/pages/academies/` | Academies table, Add/Edit academy, academy page, results (dialogs in `components/`) |
| `front/src/pages/packages/` | Packages page (its two edit dialogs in `components/`) |
| `front/src/lib/` | Small helpers: money (paise to "₹1,999"), dates, number formats |
| `front/src/tokens.css` | Figma design tokens (colours, type, spacing, shadows) |
| `front/src/index.css` | Tailwind set-up: turns the tokens into classes like `bg-brand` |

## 9. Notes on choices

- **Plain SQL migrations** instead of Prisma (which the plan suggested): the
  tables use Postgres features (arrays, partial unique indexes, checks) that
  read most clearly as SQL, and there is one less tool to learn.
- **Icons:** the Figma icons are drawn with the matching icons from
  `lucide-react`, by the same names as in Figma (see `front/src/components/ui/icons.js`).
- **Tailwind's own colours are switched off**, so only Figma colours can be used.
