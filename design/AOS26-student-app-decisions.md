AOS26

# Student app: decisions

> The app's code lives in [AOS26-student-app](https://github.com/TNlucfer01/AOS26-student-app). The same document is kept there; change that one first, then this copy.

Agreed with Aathi on 2026-12-23. `SD-n` is a Student app decision. `D-n` is one of the shared decisions in [AOS26-00-overview.md](AOS26-00-overview.md), and `AD-n` is an Academy app decision.

**Two shared decisions change for the Student app.** SD-5 and SD-15 add Skip to the exam screen of D-57. SD-13 replaces the orange in D-43 with the blue theme. SD-2 answers the open question OQ-1.

| ID | Decision |
|----|----------|
| SD-1 | **Student app: 4 tabs.** Home, Tests, Competitions and Progress, with a bell for messages and a profile icon. Parents use the child's login (D-17), so there is no parent app or sign-up. No certificates in the app for now. |
| SD-2 | **Students see the right answers only after the Assessment ends.** On hand-in they see their marks and which questions were right, wrong or skipped; the right answers show once the Assessment has ended, because everyone at a level gets the same questions. Closes OQ-1. |
| SD-3 | **Student app code** lives in its own private repo. It launches on **Android first**; iPhone comes later. |
| SD-4 | **One Student login at a time on a phone.** Brothers and sisters log out to switch. |
| SD-5 | **Students can Skip a question** and come back to it before handing in, in Assessments and in Competitions. A Skipped question left without an answer gets no mark. Changes D-57, which gave the exam screen only Save & next. |
| SD-6 | **Late answers.** If the internet drops, the student keeps answering and the phone keeps the answers. For an Assessment, answers given in time still count when they reach the server up to **10 minutes** after the time runs out. For a Competition they never do: only answers that arrived before the deadline count, because it is ranked. |
| SD-7 | **Only the academy resets a Student login's password** (Send login again). The Student app has no change or forgot password screen; it tells the family to ask their academy. |
| SD-8 | **Going back in a test:** before handing in, a student can go back only to Skipped questions, not to ones they answered. *(Offered to Aathi as the suggested answer, and not objected to.)* |
| SD-9 | **Rank in the Student app** shows only for Competitions. For Assessments a student sees only their own marks; the academy still sees Rank in Level. *(Offered to Aathi as the suggested answer, and not objected to.)* |
| SD-10 | **Login paused and a paid exam.** Login paused still stops an academy's students from logging in, except that a student with a paid Registration can log in to sit that exam on its day. *(Offered to Aathi as the suggested answer, and not objected to.)* |
| SD-11 | **Two phones, one login.** The same Student login can stay logged in on more than one phone until Log out. A running test or exam moves to the phone that opened it last. *(Offered to Aathi as the suggested answer, and not objected to.)* |
| SD-12 | **Phone notifications from launch**, through a Firebase project Aathi sets up. The **Play Store is skipped for now**. |
| SD-13 | **Student app look:** the blue theme it shares with the Academy app. Replaces the orange in D-43 and the step 8 colour table. English only for now. |
| SD-14 | **When right answers show** (SD-2): once the last student still taking the Assessment has finished and Late answers can no longer arrive, because a student who starts just before the end keeps their full minutes (AD-12). *(Offered to Aathi as the suggested answer, and not objected to.)* |
| SD-15 | **Coming back to a Skipped question**, the same in an Assessment and a Competition. Pressing Skip adds the question to a **Skipped (n)** button at the top, next to the timer. Pressing it at any time shows the Skipped question numbers as big buttons; the student presses one, answers it, and returns to the question they were on. The last screen shows how many are answered and Skipped, with the same number buttons above **Hand in**. If the time runs out, they are handed in as Skipped and every saved answer still counts. Only Skipped questions show there (SD-8). |
| SD-16 | **Getting the Student app without the Play Store:** the APK is on a page of the Markitech website, and the Student login message carries the link. Families allow the install on their phone. |
| SD-17 | **Build order for the Student app:** 1. login, Home and Tests; 2. messages with phone notifications; 3. Progress; 4. Competitions. |
| SD-18 | **Progress counts Assessments only.** Competition marks stay on the Competitions tab, because every student has a different Paper. |
| SD-19 | **Work already sent or started always finishes.** After an academy's plan ends, its students can still take Assessments already sent and see old marks. A student who is inside a test when Login paused starts can finish it. |
