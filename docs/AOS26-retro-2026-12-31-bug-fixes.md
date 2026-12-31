AOS26

# Retro: the bugs of the architecture review, 31 Dec 2026

All 63 cards with a bug, and the real bugs among the small fixes. The first nine pull requests (#240 to #248) went in one by one. The rest went in as one for each repo: server and website #294, Academy app #232, Student app #68.

## What went well
- Every fix has a test that failed on the old code first. Reading alone was wrong in the details of several cards, and the failing test showed what really happened.
- One small pull request per bug kept each change easy to read. Joining them on one branch before merging found the clashes while nothing was live.
- The website's forms are now tried in a real Chrome, so Back, double presses and dialogs have tests.

## What went wrong
- #241 and #243 each passed alone and broke together: paying a renewal onto another Package failed live until #248. They were merged before anyone had run them together.
- #253 and #258 clashed the same way (the largest answer that can be typed), but the joined branch showed it before the merge.
- The Student app's checks stop at the first badly formatted line, before any test runs. Three "failing first" runs had to be repeated, because they had only failed on the formatting.
- The two apps keep a copy of the server's example answers, and each change of an answer had to be copied by hand.

## Added with this retro
- D-100: the rules that were settled on the way.
- `CLAUDE.md`: where the new shared modules are.
- `AOS26-CODING-STANDARDS.md`: percents come from the server; see a bug's test fail first.

## To add
- Before merging several open pull requests, join them on one branch and run its checks. With more than a few that touch the same files, merge the joined one.
- A check in both apps that compares their copy of the examples with the server's.
- Run the Student app's tests even when the formatting check fails.

## Still open
- Left alone, because nobody could make them happen: an Add-on paid while the plan is ended by hand, a student made inactive while a Competition closes, and the empty file a failed save may leave on Android 9 and older.
- The apps' fixes were tested by their automated tests, not yet on a phone.
