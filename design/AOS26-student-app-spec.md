AOS26

# Student app: spec

> The app's code lives in [AOS26-student-app](https://github.com/TNlucfer01/AOS26-student-app). The same document is kept there; change that one first, then this copy.
>
> Written 2026-12-23 from the grill-with-docs session (3 rounds, all agreed). Decisions: SD-1 to SD-19 in `AOS26-student-app-decisions.md`. Screens: the "Student app screens" page (codes like T-4 below). Words in capitals (Assessment, Attempt, Skipped) are used as in `AOS26-GLOSSARY.md`. Nothing here is built yet.

## Problem Statement

Academies can already send an Assessment and enter students in a Competition, but no student can take either one. There is no Student app. Families get messages that only the Student app can show, and parents have no way to see how their child is doing.

The server is partly ready. The Competition exam works on the server, and messages are saved in the family's inbox. Student login, taking an Assessment, Progress and reading the inbox don't exist yet.

## Solution

A Flutter phone app for Android, used by the student and their parent with the one Student login. It has 4 tabs (Home, Tests, Competitions, Progress), a bell for messages and a profile icon. A test shows one sum at a time with a big number pad and a timer. It keeps going when the internet drops, and it lets the student Skip a sum and come back to it in one or two presses.

It is built in 4 parts, each usable by itself (SD-17):

| Part | What it gives families | Database change |
|------|------------------------|-----------------|
| 1. Login, Home, Tests | Log in and out, take a test, see marks and right answers | **Yes**: login safety, and which phone holds a running test |
| 2. Messages and notifications | Read messages, get a phone alert | No (tables are there) |
| 3. Progress | Graphs, all marks, level history | No |
| 4. Competitions | See entries, sit the exam, see marks and rank | **Yes**: which phone holds a running exam, and a new "results are out" message |

A tab, the bell and the Competition card on Home stay hidden until their part is built, so families never meet an empty feature.

## User Stories

### Part 1: Login

1. As a parent, I want the login message to have a link to the app, so that I can install it without the Play Store.
2. As a parent, I want the download page to show how to allow the install, so that the phone's warning doesn't stop me.
3. As a parent, I want to log in with my child's roll number and password, so that we both use one login.
4. As a student, I want to stay logged in until I press Log out, so that I don't type the password every time.
5. As a parent, I want the same words for a wrong roll number and a wrong password, so that nobody can find out which roll numbers exist.
6. As a parent, I want login to stop for 15 minutes after 5 wrong passwords, so that nobody can guess it.
7. As a parent who lost the password, I want to be told to ask the academy, so that I know what to do.
8. As a parent, I want a new password from the academy to log out every phone that used the old one, so that the old password is really dead.
9. As a family with an Archived student, I want to see that the academy archived this login, so that I know who to contact.
10. As a family of an academy with Login paused, I want to be told that the academy's login is paused, so that I don't think I have the wrong password.
11. As a parent of two children, I want to log out and log in as the other child, so that both can use one phone.
12. As a parent, I want to stay logged in on my phone and on my partner's, so that we can both follow our child.

### Part 1: Home

13. As a student, I want the test I have to take at the top of Home, so that I find it at once.
14. As a student, I want to see how many questions, how many minutes and when it ends, so that I can choose when to start.
15. As a student who closed the app in the middle of a test, I want a Continue button with the time left, so that I get straight back in.
16. As a student, I want to see my last result and my Level on Home, so that I know where I stand.
17. As a new student, I want Home to say there are no tests yet, so that an empty screen doesn't look broken.
18. As a student with no internet, I want to see what was last loaded and when, so that I know it may be old.
19. As a student, I want a clear message and Try again when Home can't load, so that I'm not stuck.

### Part 1: Taking a test

20. As a student, I want a page before the test with the rules, so that the timer doesn't surprise me.
21. As a student, I want one sum at a time with big numbers, so that I can read it on a phone.
22. As a student, I want a big number pad on the screen, so that the phone's keyboard doesn't cover the sum.
23. As a Level 8 student, I want a point key, so that I can type a decimal answer.
24. As a student, I want to see which question I'm on and the time left, so that I can plan.
25. As a student, I want Save & next to save my answer straight away, so that nothing is lost.
26. As a student, I want to Skip a sum I can't do, so that I don't waste time on it.
27. As a student, I want a Skipped (n) button next to the timer, so that I can go back at any time.
28. As a student, I want the Skipped numbers as big buttons, so that I can press 21 and be there.
29. As a student, I want to return to the sum I was on after answering a Skipped one, so that I don't lose my place.
30. As a student, I want sums I have answered to stay as they are, so that I don't change one by mistake.
31. As a student at the end, I want to see how many I answered and Skipped, with the Skipped numbers above Hand in, so that I can finish them.
32. As a student, I want to be asked before I leave a test and told that the timer keeps running, so that I don't leave by mistake.
33. As a student whose internet drops, I want to keep answering, so that I don't lose my time.
34. As a student whose internet was off when the time ran out, I want my saved answers to count if they arrive within 10 minutes, so that a bad connection doesn't cost marks.
35. As a student, I want my test handed in for me when time runs out, so that everything I saved counts.
36. As a student who started just before the end time, I want my full minutes, so that it's fair.
37. As a parent, I want to open a running test on my phone when my child's battery dies, so that they can go on.
38. As a student, I want the first phone to say that the test moved to another phone, so that I know why it stopped.
39. As a student whose academy's plan has ended, I want to take a test already sent to me, so that I don't miss it.
40. As a student inside a test when my academy's login is paused, I want to finish it, so that my work counts.

### Part 1: Marks

41. As a student, I want my marks as soon as I hand in, so that I don't have to wait.
42. As a student, I want to see right, wrong and Skipped counts and my time, so that I know how I did.
43. As a student, I want to see every question with my answer marked right, wrong or Skipped, so that I can look at my mistakes.
44. As a student, I want the right answers once the test has ended for everyone, so that I can learn from them.
45. As a student who looks before then, I want to be told when the right answers will show, so that I come back.
46. As an academy, I want right answers hidden while anyone is still taking the test, so that they can't be passed on.
47. As a student, I want to see only my own marks, with no rank, so that a test is about my own growth.
48. As a student, I want a list of finished tests, with Missed on those I didn't take, so that I can find old marks.

### Part 1: Profile

49. As a parent, I want to see my child's name, roll number and Level, so that I can check them.
50. As a parent, I want to call or WhatsApp the academy from Profile, so that I can ask for a correction or a new password.

### Part 2: Messages and notifications

51. As a parent, I want a phone alert when a test is sent, reminded or an exam is set, so that we don't miss it.
52. As a parent, I want to press the alert and land on that message, so that I don't have to search.
53. As a parent, I want a bell with the number of new messages, so that I know something is waiting.
54. As a parent, I want to read a message in full and open the test it is about, so that I can act on it.
55. As an academy, I want Seen to show once the family opens the message, so that I know who has read it.
56. As a parent who said no to alerts, I want messages to wait in the app, so that nothing is lost.
57. As a parent, I want alerts to stop on a phone after Log out, so that another child's messages don't show there.

### Part 3: Progress

58. As a parent, I want a graph of right answers over the last 6 tests, so that I can see growth.
59. As a parent, I want a graph of time taken over the same tests, so that I can see speed.
60. As a parent, I want all past marks in one list, with the number of tests, the average and the best, so that I see the whole picture.
61. As a student, I want my Level history as beads on a rod, so that I can see how far I have come.
62. As a parent, I want to be told that the academy decides when a student moves up, so that I don't expect the app to do it.

### Part 4: Competitions

63. As a student, I want a list of Competitions my academy entered me in, so that I know what is coming.
64. As a student, I want the exam day, my Slot, the number of questions and the minutes, so that I can be ready.
65. As a student, I want Start exam to work only inside my Slot, and to say when it opens, so that I don't try too early.
66. As a student, I want to be told by when to start to get the full time, so that I don't lose minutes.
67. As a student, I want the exam to work like a test, with Skip and the Skipped (n) button, so that there is nothing new to learn.
68. As a student, I want to be told before I start that exam answers count only if they reach the server in time, so that I use a good connection.
69. As a student who handed in, I want to be told that marks come when Markitech releases them, so that I don't keep checking.
70. As a student, I want a message when the results are out, so that I know to look.
71. As a student, I want my marks, time and rank in my Level, so that I see how I did.
72. As a student who missed the Slot, I want to see Absent, so that I understand why there are no marks.
73. As a student with a paid entry, I want to sit the exam even if my academy's plan has ended or its login is paused, so that I don't lose a paid place.

## Implementation Decisions

### The two pieces

- **The app:** a new Flutter app for Android in its own private repo (SD-3), laid out like the Academy app (same folders, API client, theme file and way of testing). It copies the shared parts it needs; there is no shared package for now. Blue theme, English only (SD-13).
- **The server:** new student routes on the shared AOS26 server. Every student route takes the student from the login token's `studentId`, never from the address or the body.

### Server modules

- **Student access** (new, one place). Says what a Student login may do now: everything, nothing with a reason, or only finish a running test or sit today's paid exam. It joins three rules that exist or were agreed: Archived student, Login paused (SD-10, SD-19) and plan ended (SD-19). The login and the check on every student request both ask it. Today the student check looks only at Archived, so Login paused doesn't stop students, although the glossary says it does.
- **Student login.** Roll number and password. It follows the Academy login: the same words for both mistakes, 5 wrong tries stop it for 15 minutes (D-27), and a token with no end date. Sending a new login ends all older tokens. No route changes or resets a password (SD-7).
- **Assessment attempt** (new, the twin of the Competition attempt module). Owns start, answer, Skip, hand in, late answers and the student's own review, with the clock passed in. The deadline rule that exists stays the one rule: start plus the time limit, not cut short by the end time.
- **Competition attempt** (changed). Accepts Skip, refuses to change a given answer, and refuses a phone that no longer holds the exam.
- **Family inbox** (extended). Lists a student's messages, counts new ones, marks one as seen, and registers or removes a phone for alerts.
- **Student progress** (new, read only). The last 6 tests, all marks and the Level history. Assessments only (SD-18).

### Rules for a test

- **Before Start** the server sends only the name, counts, minutes and end time, never the questions. After Start it sends the student's paper without right answers. The phone never holds a right answer until the server releases it.
- **One Attempt per student.** Pressing Start twice, or opening it again, returns the same Attempt with the answers so far.
- **Skip is saved** as an answer row with no answer, so the Skipped list is the same after a restart or on another phone. The tables already allow this, and Attempt review already reads it as Skipped.
- **An answer can't be changed** once given (SD-8). Sending the same answer again is fine, so the phone can safely retry.
- **Marks** are worked out by the server at hand-in: score, accuracy and time taken. The automatic hand-in must save accuracy too. Today it saves only the score and time, so such a test would be missing from averages on the Academy app's Home and Promote.
- **Late answers (SD-6).** The phone keeps each answer with the time it was given and sends them in order when the internet is back. For an Assessment the server takes answers given before the deadline that arrive up to 10 minutes after it, then works out the marks again. For a Competition it refuses anything after the deadline, as it does now.
- **Handing in without internet:** the phone keeps the hand-in and sends it after the answers. Until then the student sees "Your answers will be sent when the internet is back", not marks.
- **Phone clock:** the timer runs from the server's deadline and the server's time, so a wrong clock on the phone doesn't give or take minutes. The late rule trusts the time the phone gives for each answer. That is an accepted risk for Assessments and the reason ranked exams don't have it.
- **Which phone holds the test (SD-11):** each phone makes its own random key when it opens a test. The last one to open it holds it. Answers from any other phone are refused with a reason the app shows. Unsent answers left on the old phone are lost, and the app says so.
- **Right answers (SD-2, SD-14)** go out only when the Assessment is closed, nobody is still inside it, and any test handed in automatically is past its 10 minutes for late answers. Until then the server leaves them out and says when they are expected.

### Being up to date

- The live server can sleep when nobody uses it, and its one-minute timer stops with it. So every student test route first brings Assessments up to date (close, hand in), as the Competition routes already do for Competitions.

### Messages

- **The Student login message** gets the download link and loses "Please change your password after logging into the Student app", since students can't (SD-7).
- **Test messages** are read inside the app, so they no longer need "Open it in the Student app" and a web link. Each message carries what it is about, so the app can open the right test, exam or Level page.
- **A new message, "results are out"**, goes to each student with a paid entry when a Competition's results are released.
- **Alerts** use the server's existing Firebase sender. It needs the Firebase key in the server's settings. Without it messages still wait in the inbox.

### Database changes (each needs Aathi's yes; a merged one goes live at once)

| Part | Change |
|------|--------|
| 1 | Students: wrong-password count, locked until, and when the password last changed |
| 1 | Attempts: which phone holds the running test |
| 4 | Competition attempts: which phone holds the running exam |
| 4 | Message log: allow the new "results are out" kind |

### Fixes this needs in the code we have

- The student Competition routes read the wrong field for who is asking (`req.user.id`). They must use `studentId`.
- Login paused must stop students as the glossary says, with the exceptions in SD-10 and SD-19.
- The automatic hand-in must save accuracy.

### Getting the app (SD-16)

- A public page on the Markitech website with the download button and the steps to allow the install. It needs no login.
- The app repo is private, so its build files can't be the public download. The APK file goes in public file storage and the page links to the newest one.
- Every release must be signed with the same key, or phones refuse the update. The key is made once and kept by Aathi, never in the repo.

### Screens

- The drawn screens are the design. Changes agreed in the grill: the Skipped (n) button and the number buttons (SD-15), and the exam rules page saying that answers count only if they arrive in time.
- No certificates, no sharing, no rank on tests, no change password.

## Testing Decisions

- A good test checks what the app or the family sees, not how the code does it.
- **Seam 1:** the student HTTP routes, called the way the app calls them, like the Academy app's route tests, plus the real-database tests for rules that live in SQL.
- **Seam 2:** Flutter widget tests for each screen against a fake student API client, as in the Academy app.
- These are the same two seams agreed for the Academy app on 14 December.
- **Must cover on the server:**
  - A student can never read another student's test, marks, messages or exam.
  - 5 wrong passwords, a new login ending old sessions, Archived, Login paused with a paid exam today, and Login paused in the middle of a test.
  - Start twice, Skip then answer, an answer that can't be changed, and the same answer sent again.
  - A late answer at 9 minutes counts, at 11 minutes doesn't, one given after the deadline doesn't, and none count for a Competition.
  - No right answer in any reply before the last student has finished.
  - The second phone takes over and the first is refused.
  - The automatic hand-in saves accuracy.
- **Must cover in the app:**
  - The Skipped (n) button: go back, answer, return to the same sum.
  - No internet in the middle of a test, the app closed and opened again, and time running out with unsent answers.
  - The empty, loading, offline and error state of each tab.
- **Prior art:** the Competition attempt tests (a clock passed in), the Attempt review tests, and the Academy login tests.

## Out of Scope

- iPhone, the Play Store, Tamil and tablet layouts.
- Certificates, sharing, and rank on tests.
- Changing or resetting the password in the app.
- Two children logged in on one phone at once.
- Noticing when a student leaves the app during a test (on hold, D-10).
- Seeing a Competition paper after the results. Only the Owner can open one (D-69).
- Practice tests, chat with the academy, and parent accounts.

## Further Notes

### To decide before the tickets

1. **Android's developer check.** Google says it will ask for a verified developer for all apps on Android phones worldwide in 2027, including apps installed outside the Play Store. Apps that aren't registered will need extra steps to install. India has no date yet on Google's page. Markitech would need to register, or many families may find the install hard.
2. **Updates.** Without the Play Store phones don't update by themselves. Suggested: the app asks the server for the newest version and shows "A new version is ready" with the download link. This wasn't discussed in the grill, so it isn't in the stories.

### Needed from Aathi

- A Firebase project, its key for the server, and its file for the app (part 2).
- A check that emails really go out on the live server. The hosting file's starting value only writes them to the log, and the first login reaches families only by email or WhatsApp.

### Where the code says something else today

- The code comments point to issue #86 in the Academy app repo for reading the inbox and registering phones. That is part 2 here.
- D-57 (exam screen with only Save & next) and the orange in D-43 are replaced by SD-5, SD-15 and SD-13.
