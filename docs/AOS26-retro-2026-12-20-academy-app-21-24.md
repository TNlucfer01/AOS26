AOS26

# Retro: Academy app tickets #21 to #24 (20 Dec 2026)

What the agent learned building the last four Academy app tickets: Promote, Plan and payments, Renew, and Change package and add-ons (server PRs #103 to #107, app PRs #69 to #72). Candidates are in order of how much they would have saved. Each one is a suggestion for Aathi to accept or drop.

## 1. A stacked PR merged into its old base, not main (process)
- **What happened:** the four tickets were stacked PRs, each based on the branch before it. #105 merged into main, and #106 merged a few seconds later while it still pointed at the #23 branch. Its code landed on that branch, not on main, and a second PR (#107) was needed to carry the same commit over. App #69 also merged before its server PR #103, so for a few minutes the app called Promote routes that weren't live.
- **Fixed:** #107 merged the #24 commit onto main.
- **Suggestion:** turn on "Automatically delete head branches" (open since the 15 Dec retro). When a base branch is deleted on merge, GitHub moves the PRs stacked on it to main by itself, so a stack can be merged top to bottom without waiting. Until then, merge one PR at a time and wait for the next one's base to show main, and merge a ticket's server PR before its app PR.

## 2. A ticket said one thing and an earlier decision said another (information access)
- **What happened:** ticket #24 says a package below the academy's student count "warns that adding is blocked". The owner website already refuses that change (D-23), and the Academy app kept that rule: it shows the warning and doesn't let the package be picked. Ticket #11's delete rule ran into D-72 the same way on 19 Dec. Both times the agent had to pick and flag it after building.
- **Identified, not fixed:** whether the Academy app should allow a change to a smaller package is still Aathi's call.
- **Suggestion:** when tickets are written from a spec, each ticket should name the decisions (D-numbers) it touches, so a clash shows before anyone builds it.

## 3. Plan payments read through the competitions repository (code design)
- **What happened:** the Waiting / Paid screen (#15) reads payments through `CompetitionsRepository.getPayment`. Renew, package changes and add-ons reuse that screen, so `PlanRepositoryRemote` now listens to the competitions repository, and `getPayment` tells its listeners whenever any payment finishes.
- **Identified, not fixed:** a small `PaymentsRepository` that owns `getPayment` and that both competitions and the plan listen to would make the seam match the domain.

## 4. CI was the only place the app was checked (tooling)
- **What happened:** the cloud session has no Flutter SDK and no `node_modules`, so only `node --check`, Prettier, `check:docs` and `check:modules` ran before each push. App PR #71 failed once on a lint (`prefer_initializing_formals`), which cost one CI round; everything else passed first time.
- **Suggestion:** nothing needs to change while CI stays fast. If more lint-only failures show up, a pinned Flutter in the cloud environment would catch them before the push.

## 5. Screens still shipped without being seen (process)
- **What happened:** the Promote tab, Plan and payments, Renew, Change package and Buy add-on were checked by widget tests against the fake API, not opened on a phone or in a browser. This is the third retro to note it.
- **Suggestion:** before the app's first release build, open each of these screens once against the real server, with test Razorpay keys for the payment links.

## 6. The daily credit cap can't be checked from a session (tooling)
- **What happened:** the session can see the plan's usage, but not how much of the day's free credit is used, so it couldn't check the $70 stop it was given.
- **Suggestion:** check the usage in Settings yourself during a long batch, or give the batch a ticket count instead of a credit amount.

## Still open from earlier retros
- Turn on "Automatically delete head branches" (15 Dec, item 1): still off, and it caused item 1 above.
- Filter words for Academies, Payments and Assessments still typed on each page (17 Dec, item 4).
- Packages table and `PlanFields.jsx` still do their own GST maths (15 Dec, item 3).
- Shared test data builders in `back/src/__tests__/helpers/` (14 Dec, twice).
- Website component tests (Vitest and React Testing Library in `front/`, needs Aathi's yes to install).
