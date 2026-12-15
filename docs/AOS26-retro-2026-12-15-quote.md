AOS26

# Retro: plan purchase Quote and the catch-up merge (15 Dec 2026)

What the agent learned building the plan purchase Quote (spec #50, tickets #51 to #54, PR #61), the Packages price change (PR #63) and the catch-up PR #65 that brought PRs #60 to #63 into `main`. Decision D-76 in [AOS26-00-overview.md](../design/AOS26-00-overview.md). Candidates are in order of how much they would have saved. Each one is a suggestion for Aathi to accept or drop.

## 1. Stacked PRs merged into branches, not into main (process)
- **What happened:** #60 and #61 targeted `AOS26-academy-standing` (PR #49), and #62 and #63 targeted #61's branch. Each was merged into its base after that base had already been merged, so none of the work reached `main`. Nobody noticed for a day, and PR #65 had to bring all four in by hand. The 14 Dec arch retro (item 6) warned about merge order but not about this.
- **Why GitHub didn't help:** the repository has "Automatically delete head branches" turned off. With it on, merging #49 deletes its branch and GitHub moves every PR that was based on it over to `main`.
- **Suggestion:** turn on "Automatically delete head branches" in the repository's settings (Settings, General, Pull Requests). Until then, before merging a PR, check that its base says `main`; if it doesn't, change the base first.

## 2. Two people changed the same screens at once (process)
- **What happened:** while #61 moved purchase prices to the server, `main` got its own GST commits (`03c7228`, `9cd324a`) on the same five files: `PackagesPage.jsx`, `PlanFields.jsx`, `dialogs.jsx`, `RecordPaymentDialog.jsx` and `money.js`. PR #65 kept `main`'s `GstPriceBreakdown` look and fed it the server's Quote numbers.
- **Suggestion:** before starting work on a screen, look at open PRs and recent commits on `main` that touch the same files (`git log origin/main -- <path>`), and agree who goes first.

## 3. GST maths came back on the website (code design)
- **What happened:** to settle the conflicts, #65 exported `gstFromBase` again. The Packages table now works out GST itself (`gstFromBase` and `withGst` in `PackagesPage.jsx`), although the API already sends `priceWithGstPerMonthPaise` and `priceWithGstPaise` and #63 had used them. The package choices in `PlanFields.jsx` also add GST themselves. D-74 allows the website to preview GST only while the owner is typing a price.
- **Identified, not fixed:** the Packages table and the package choices in `PlanFields.jsx` still do their own GST maths. The edit forms (`PackageDialog.jsx`, `AddonDialog.jsx`) are the allowed typing preview.
- **Suggestion:** show the server's with-GST fields on those two screens, and add a lint rule (`no-restricted-imports`) that allows `gstFromBase` and `withGst` only in the two edit forms.

## 4. "Closes #51" didn't close anything (information access)
- **What happened:** GitHub only closes issues named in a PR when that PR merges into the default branch. #61 and #62 merged into other branches, and #65 didn't name them, so spec #50 with tickets #51 to #54, and spec #55 with tickets #56 to #59, are all still open although their work is on `main`.
- **Suggestion:** close #50 to #59 now, and when a catch-up PR like #65 brings work in, list the issues it closes.

## 5. The Quote had no decision in the overview (information access)
- **What happened:** D-74 points to "the Quote (spec #50)", but the rules the owner sees (a save is refused when the price changed; a package change paid after more students were added is flagged "needs a look") were only written in the spec and the PR.
- **Done:** D-76 in the overview, a pointer to `plan.quote.js` and `front/src/lib/quote.js` in `CLAUDE.md`, and the glossary's Quote entry now says what happens when the price changed.

## 6. Cloud branches can't follow the naming rule (process)
- **What happened:** #61's branch was `claude/project-thread-scm83f`, not `AOS26-<topic>`, because that cloud session could only push to that branch. The PR description said so.
- **Suggestion:** none needed while the PR says why; keep doing that.

## Still open from earlier retros
- Shared test data builders in `back/src/__tests__/helpers/` (14 Dec, twice).
- A check that nothing outside `academy.standing.js` compares an academy's `status` (14 Dec).
- Filter dropdowns keep their own words (14 Dec arch, item 5).
- Website component tests (Vitest and React Testing Library in `front/`, needs Aathi's yes to install). The website `*.test.js` files now run in `npm test` (front 10 pass in #65).
