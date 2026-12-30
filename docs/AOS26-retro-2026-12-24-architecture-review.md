AOS26

# Retro: fixes from the architecture review, 24 Dec 2026

The proven bugs, the Strong and Worth exploring cards and eight of the nine small fixes, as pull requests #170 to #196.

## What went well
- Each card gave one module and one test table, so the same rule is now asked in one place by the owner website and both apps.
- The tests and a second read found mistakes in the new code before anyone saw it: a lost import after a merge, and a plan's note box that had been dropped.

## What went wrong
- The competition tests failed every day after half past 12, India time, because they used the real clock. Every branch needed that fix before its checks could pass.
- The cards touch the same files, so the pull requests build on each other: 27 of them, to merge in one fixed order. Fewer, larger ones per area would have been easier to merge.
- Nothing opens the website in a browser. Dialogs, Back and paging were only checked through the plain functions beside them.

## Added with this retro
- `CLAUDE.md`: where the new modules are.
- `AOS26-CODING-STANDARDS.md`: no real clock in tests, and the website asks the server before it offers an action.
- D-87 in `design/AOS26-00-overview.md`: the words for what happened to a message.

## To add
- A small browser test that logs in and opens each page once.
- Card 20 (one form for a message on every channel), when the next channel or message kind arrives.
- Cards 19, 21 and 32 were left out: the review calls them speculative.
