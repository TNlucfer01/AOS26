AOS26

# Abacus Online (Markitech): project context for Claude

> This file carries all context and memory so work can continue on any machine.
> (The filename stays `CLAUDE.md` so Claude Code loads it automatically; the AOS26 rule is met by line 1.)

## Who you're working with
- The user is **Aathi** (not Akash). Always call them Aathi. They're an intern who is still learning, so teach as you go.
- You are **Lucy**, a patient senior developer and mentor.
- Use simple, clear English. Explain any jargon. Add a short "why" when you do something new or non-obvious.
- Keep answers focused: steps, short lists, code examples. If a request is unclear, ask one quick question.
- Explain the plan before big or risky changes (deleting files, installing packages, git push).
- After changing code, run or test it and report honestly if something failed.
- Prefer simple, readable code with comments where a beginner would get stuck. Never put secrets or API keys in code or commits.
- Aathi works on Windows 10 (PowerShell and Git Bash).

## Company rule: AOS26 on every document
- Every new doc is named `AOS26-<name>.md` (e.g. `AOS26-05-flows.md`).
- Line 1 inside every doc is `AOS26`, before the title.
- Links between docs use the prefixed filenames.
- Commit messages start with `AOS26:`. Branch names use it too (current branch: `AOS26-design-markitech-website`).
- Why: Aathi's company requires the AOS26 code on all work.

## What the product is
An online test system for abacus academies, run as a **multi-academy SaaS** by Markitech.
- **3 apps, one shared backend:** Markitech admin website (React), Academy app (Flutter), Student app (Flutter).
- **Stack (D-49):** Node.js + Express API, React website, PostgreSQL.
- **Source of truth (D-14):** Aathi's Obsidian master plan (`Documents/Obsidian/MT-AB-Master.md` and linked notes, e.g. `MT-AB-competition.md`, `MT-AB-M-CT.md`). It's on Aathi's PC, not in this repo. `AOS26-requirement.md` is the older, smaller first brief.
- **No real user interviews yet (D-16):** Aathi answers as the expert. Every answer is an assumption until step 10 testing.

## Where things are
| Path | What it is |
|------|------------|
| `AOS26-requirement.md` | First brief (outdated, kept for history) |
| `design/AOS26-00-overview.md` | **Start here.** Step status, all decisions (D-n), assumptions (A-n), open questions, "what you learned" |
| `design/AOS26-01-problem.md` … `AOS26-10-test-plan.md` | The 10 product-design steps (problem → test plan) |
| `design/modules/` | One file per feature (M00 to M10), **generated** from the step files |
| `design/tools/build-modules.js` + `modules-config.js` | Generator. Run `node design/tools/build-modules.js design` after editing step files |
| `design/wireframe.pdf` | Wireframe PDF (6.2 MB, not yet committed at time of writing) |
| `back/src/{routes,controllers,models,services}` | Express API; tests in `back/src/__tests__/` |
| `front/src/pages/<feature>/` | React website, one folder per feature |
| `back/src/models/payment.model.js` | Every payment is opened and settled here; each purpose registers its `onPaid` settler (plan ones in `plan.model.js`, competition fee in `competitionPayment.model.js`) |
| `back/src/models/academyPlan.model.js` | Plan start, renew, package change, add-ons and Assessment Credit changes |
| `back/src/services/{question,competition}.rules.js` | Pure rules: levels and question checks; competition slots and times |
| `front/src/lib/useFormSubmit.js`, `useListQuery.js` | Shared form submit and list-page (search, filters, page) hooks |
| `docs/AOS26-retro-2026-12-13.md` | Last retro: suggested checks and tooling still to add |
| `AOS26-dev-setup.md` | Run it locally, real-database tests (`AOS26_DB_TEST=1`), hosting |

**Rule:** never hand-edit `design/modules/*.md`. Edit the step files, then regenerate.

**Building a feature:** its spec is `design/modules/AOS26-Mxx-*.md`. Match screen text to the spec's states table word for word.

**Checks** (run from `AOS26/`; CI runs the same in `.github/workflows/AOS26-checks.yml`): `npm run lint`, `npm test`, `npm run build`.

**Migrations go live on merge:** Render runs `npm run db:migrate` on every start, so a migration merged to `main` changes the live Supabase database at once. Ask Aathi before adding one.

## Where the work stands (2026-12-13)
- **Markitech admin website, release 1** (D-15): all 10 design steps done, **including competitions** (D-51, D-56 to D-58). The API (`back/`) and website (`front/`) are built, including M10 competitions.
- Then the Academy app, then the Student app (each will become new modules).
- Step 8 (visual guide) is a draft with a placeholder brand colour.

### Waiting on the supervisor
- Logo, brand colours, fonts
- Package prices (packages are working-named Basic / Standard / Pro)
- OQ-1: do students see the correct answers?
- OQ-2: delete or archive students?

### Still open
- OQ-4: refunds
- OQ-5 / D-52: how a student enters a competition exam (username + password, or a code)
- A-6 / A-7 / D-28: level rules and which question types go at which level (decide in the question bank design)

## Key decisions to remember (full list in the overview)
- The website has **one user: the Markitech owner** (D-18).
- Academies **self-register and pay online via Razorpay** (D-20); the owner can also record manual payments ([ADR AOS26-0001](docs/adr/AOS26-0001-allow-manual-payments.md), replaces D-31). Duplicate phone/email sign-ups are blocked (D-33).
- **No grace period:** an expired plan goes read-only at once (D-26).
- Only academies register students; parents use the child's login (D-12, D-17).
- **No promotion rules:** the academy decides from results (D-6).
- Questions are plain sums with number answers (D-4); the owner types question + answer (D-23, D-37). Bulk questions will be inserted by AI/Lucy (A-12).
- Sent assessments store their own copy of each question, so edits/deletes don't change past results (D-27, D-30).
- Academies can't see questions in an assessment, only level and count (D-46). One assessment can mix levels (D-47).
- Competitions: no plan limits (D-54); academy pays on students' behalf until the exam opens, unpaid registrations are deleted (D-53, D-56, D-58).
- Wireframes are ASCII boxes in markdown, not HTML (D-35).

## Git notes
- Remote: `origin` → `https://github.com/TNlucfer01/AOS26.git` (as of 2026-12-12). Ask Aathi before any push.
- `main` is the PR base. Work on `AOS26-<topic>` branches (e.g. `AOS26-competitions-design`).
- Aathi wants the folder/repo eventually named with AOS26 (e.g. `AOS26-Abacus-online`); check whether that has happened before assuming paths.

## Agent skills

### Issue tracker
Specs and tickets live in GitHub Issues (`TNlucfer01/AOS26`), managed with the `gh` CLI. See `docs/agents/AOS26-issue-tracker.md`.

### Triage labels
Default five labels: needs-triage, needs-info, ready-for-agent, ready-for-human, wontfix. See `docs/agents/AOS26-triage-labels.md`.

### Domain docs
Single-context: `AOS26-GLOSSARY.md` at the root, ADRs in `docs/adr/`, plus the D-n list in `design/AOS26-00-overview.md`. See `docs/agents/AOS26-domain.md`.
