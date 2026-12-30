AOS26

# Retro: the owner's results page, one level per test and the Dashboard chart, 29 Dec 2026

An assessment's results page shows how the test went, a student's page shows the one level each test was sat at, and the Dashboard has the revenue chart: #229, decision D-92.

## What went well
- The Academy app's `resultsByLevel` already worked out ranks and averages, so the owner's page needed one small module on top of it, and both apps show the same numbers.
- All three apps were searched before any code for places that list several levels for one student's test. Only the owner's student page did, so neither phone app needed a release.
- GitHub's checks passed the first time, with the browser check opening the Dashboard, a results page and a student's page.

## What went wrong
- D-83 (23 Dec) said that a result shows the level of the paper sat, but the owner's student page still listed every level the test was sent to. The database test of that rule checked the owner's results and the Academy app's pages, not that one.
- The results page kept to its first short spec (name, marks, time) after the Academy app's own results page had grown well past it.

## Added with #229
- The database test of D-83 now checks the owner's student page too.
- `services/assessment.results.js` and `useRevenue.js` are in the table in `CLAUDE.md`.

## To add
- When a decision changes how a result is shown, list every page that shows one, in all three apps, and have the test check each.
- When one app's page gains something, ask whether the same page in the other apps should have it.

## Still open
- Nobody has looked at the new pages by eye yet, on a small laptop screen above all: the students table has six columns.
- The Firebase copy of the website needs its own deploy. Until then its student page shows "—" under Levels.
- Opening one student's answers from the results page is still for version 2.
