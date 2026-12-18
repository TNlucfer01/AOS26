AOS26

# Retro: short competition papers, sorting and status words (17 Dec 2026)

What the agent learned fixing short competition papers and the two points from the 17 Dec architecture review (PR #76). Decisions D-79 and D-80 in [AOS26-00-overview.md](../design/AOS26-00-overview.md). Candidates are in order of how much they would have saved. Each one is a suggestion for Aathi to accept or drop.

## 1. A check on one table guarded a change to another, with no shared lock (code design)
- **What happened:** Open registration counted the question bank, then opened the competition, in two separate steps. A question delete or level move, or a raised question count, could slip in between, or happen any time after opening, with nothing checking. Papers are drawn when the first slot opens, so a level that had dropped short gave students fewer questions, and they were still marked out of the full count.
- **Fixed in #76:** one bank lock (`questionBank.lock`) that all four actions take before their own row, and a refusal (`BANK_IN_USE`) for a delete or move that would leave an open competition short.
- **Done:** a coding standard: a rule that reads one table to allow a change to another takes the same lock as every change that could break it, and takes the locks in the same order.

## 2. Marks were worked out from the setting, not from what the student got (code design)
- **What happened:** results, certificates and the student result all used the competition's `question_count` as "out of", not the paper the student actually got. Any short paper silently marked a student down.
- **Fixed in #76:** "out of" is each paper's own length, and the competition page warns when any paper came out short.
- **Done:** a coding standard: a score is out of the questions that student was given.

## 3. Two copies of the sort rule, and the tests checked the copy nobody used (code design)
- **What happened:** `sortRows()` in `front/src/lib/sortRows.js` was used only by its tests. The table really sorted with its own copy in `Table.jsx`, so a green test said nothing about the screen. The server's paged lists also sorted empty text first, unlike the website.
- **Fixed in #76:** `sortRows.js` owns the whole rule and `Table.jsx` only hands it to DataTables; the tests sort cells the way the table does. The server treats empty text as blank (`textColumn`), so blanks go last everywhere.
- **Done:** a coding standard: test the function the screen or route really calls, and delete an export only tests use.

## 4. Filter words were typed separately from badge words (information access)
- **What happened:** D-74 moved badge words to the server (`words.js`), but each page still typed its own Status filter labels, so the two could drift.
- **Fixed in #76:** Students and Competitions take their filters from `front/src/lib/statusChoices.js`, and a test checks them word for word against `words.js`.
- **Identified, not fixed:** the Academies, Payments and Assessments filters still type their own words.

## 5. The Matt Pocock skills can't be called by an agent (tooling)
- **What happened:** `grill-with-docs`, `to-spec`, `to-tickets` and `retro` only run when a person types them. The agent couldn't start them itself, so it asked Aathi to type the grill, kept the spec and tickets in its task notes instead of GitHub issues, and wrote this retro by hand because `/mattpocock-skills:retro` isn't installed in the cloud session.
- **Suggestion:** when you hand the agent a batch and go away, type `/mattpocock-skills:grill-with-docs` first, or say up front that it may keep the spec and tickets in its notes. If you want the retro skill in cloud sessions, add it as an organization plugin or a project skill.

## 6. Screens shipped without being seen (process)
- **What happened:** the short-paper warning on the competition page and the two Status filters were build-checked and unit-tested, not looked at in a browser. The 15 Dec review (Tabs, Archive button) ended the same way.
- **Suggestion:** before merging a PR that changes a screen, open it once in Chrome, or ask the agent to, and note in the PR that it was seen.

## Still open from earlier retros
- Turn on "Automatically delete head branches" (15 Dec, item 1): still off.
- Packages table and `PlanFields.jsx` still do their own GST maths (15 Dec, item 3).
- Shared test data builders in `back/src/__tests__/helpers/` (14 Dec, twice).
- A check that nothing outside `academy.standing.js` compares an academy's `status` (14 Dec).
- Website component tests (Vitest and React Testing Library in `front/`, needs Aathi's yes to install).
