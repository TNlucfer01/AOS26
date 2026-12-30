AOS26

# Abacus Online

An online test system that Markitech runs for many abacus academies: academies sign up and pay, enter their students, and send them assessments; Markitech also runs competitions open to students from every academy.

## People and organisations

**Owner**:
The Markitech owner, the only user of the Markitech website.
_Avoid_: Admin, super admin

**Academy**:
An abacus school that uses Abacus Online to test its own students.
_Avoid_: Institute, centre, client

**Academy standing**:
Where an **Academy** stands right now: Not paid yet, Active, Expired (read-only, D-26) or Login paused. It is worked out from the plan end date every time, never stored, and it decides what the Academy may do (add or approve Students, buy **Add-ons**, change **Package**). Login paused shows first, but the expiry rules still apply.
_Avoid_: Academy status (the stored column, which stays 'active' after the plan ends)

**Sign-up**:
An **Academy** joining Markitech and starting a **Subscription**—either entered by the **Owner** or self-registering online.
_Avoid_: Academy registration, onboarding

**Not paid yet**:
An **Academy** added without a first **Payment**, having no active **Subscription** or login yet.
_Avoid_: Pending academy, unpaid academy

**Login paused**:
A temporary hold placed by the **Owner** with a reason that stops an **Academy** and its **Students** from logging in while their **Subscription** keeps running. A **Student** with a paid **Registration** can still log in to sit that exam on its day (SD-10).
_Avoid_: Suspended, deactivated

**Archived academy**:
An **Academy** the **Owner** has put aside instead of deleting it (D-77). It shows an Archived badge at the bottom of the Academies list; its logins, **Students** and **Subscription** carry on as before, and the **Owner** can unarchive it.
_Avoid_: Deleted academy, inactive academy

**Student**:
A child enrolled under an **Academy**; entered by the **Academy** or by the **Owner** on the academy's behalf.
_Avoid_: Learner, candidate, user

**Waiting approval**:
A **Student** awaiting confirmation before taking **Assessments** or **Competitions**; still counts toward the academy's student limit.
_Avoid_: Pending student, unapproved

**Archived student**:
A **Student** their **Academy** (or the **Owner**) has put aside instead of deleting them (AD-21, app ADR AOS26-0002). They can't log in ("Your academy has archived this login. Please contact your academy."), don't count toward the student limit, show on Students only under the Archived chip, can't be picked for new **Assessments** or **Competitions**, and keep every attempt, **Promotion** and certificate. Unarchive brings them back as Active, only while the **Academy** is under its limit. Unlike an **Archived academy**, an Archived student really can't log in.
On screen: **Inactive** (Make inactive, Make active again) (app AD-33).
_Avoid_: Deleted student, removed student

**Student import**:
Adding many **Students** to one **Academy** from an Excel file, by the **Academy** or the **Owner**. Good rows are added together as **Waiting approval**; rows with mistakes are listed to fix, and students already there are skipped (D-90).
_Avoid_: Bulk upload, mass add

**Student login**:
The one username and password a student uses for everything in the Student app, including competitions.
_Avoid_: Exam code, access code, competition login

## Levels

**Level**:
A student's stage in the abacus course, from Pre-level to Level 8; the academy decides when a student moves up.
_Avoid_: Grade, class, stage

**Pre-level**:
The level before Level 1, for the youngest beginners.
_Avoid_: Level 0, beginner level

## Competitions

**Competition**:
A timed exam that Markitech runs for students from any academy; it always covers every level, from Pre-level to Level 8, and is ranked separately for each level.
_Avoid_: Contest, event, olympiad

**Registration**:
One **Student** entered in one **Competition**, in one **Slot**, by their **Academy** (or by the **Owner** on the academy's behalf); it holds a **Seat**, and it is unpaid or paid. The competition's hours can't be cut while it sits in a **Slot** they would drop (D-82).
_Avoid_: Entry, enrolment, sign-up

**Seat**:
One place for one student in a competition; a competition has a fixed number of seats in total, taken first come, first served.
_Avoid_: Spot, place

**Slot**:
A one-hour exam time inside a competition's day (for example 10:00 to 11:00); the academy picks a slot for each registration, and the student must sit the exam inside it.
On screen: **Exam time** (app AD-33).
_Avoid_: Session, batch, shift

**Paper**:
The fixed set of questions one student answers in a competition, drawn at random for them from the question bank at their level; no two students need to share a paper. A student is marked out of the questions on their own paper, which is the competition's number of questions unless the bank ran short when papers were drawn (D-79).
_Avoid_: Question set, test, exam sheet

**Absent**:
A paid student who did not start the exam inside their slot; they get no rank. A student who started and is still inside the exam is not Absent (D-71).
_Avoid_: No-show, missed

**Competition attempt**:
One **Student**'s sitting of their **Paper** in one **Competition**: started inside their **Slot**, then submitted by them or submitted for them at the deadline (the earlier of the time limit and the Slot's end). One attempt per **Registration**, no retake (D-66, D-71).
_Avoid_: Exam session, try

**Withdrawal**:
An academy taking back an unpaid registration, which frees its seat.
On screen: **Remove from competition** (app AD-33).
_Avoid_: Cancellation, unregister

## Plans and Billing

**Billing**:
The money and **Subscription** lifecycle for an **Academy**, covering **Sign-up** activation, renewals, **Package** changes, **Add-ons**, **Limit Overrides**, **Assessment Credits**, and **Competition** fee **Payments**.

**Package**:
A subscription plan sold to an **Academy** with a monthly price, a student limit, and monthly **Assessment Credits**; can be retired from new sign-ups without affecting existing academies.
_Avoid_: Plan, tier

**Add-on**:
An optional top-up an active **Academy** can buy mid-plan to add extra student seats or extra **Assessment Credits**; can be hidden when no longer offered.
_Avoid_: Extra, booster

**Subscription**:
One active or ended billing period of a **Package** for an **Academy**, recording the price locked at purchase.
_Avoid_: Membership, contract

**Quote**:
What a plan purchase (first plan, renewal, **Package** change or **Add-on**) costs and gives right now: base amount, 18% GST, total, and the credits and student places it adds. The server works it out; the website only shows it. Nothing is stored: a fixed-price purchase is priced again when it is saved, and refused with "The price changed, check it again." if it no longer matches what the owner was shown (D-76).
_Avoid_: Estimate, price check

**Plan purchase**:
A renewal, a **Package** change now or an **Add-on**, bought by the **Academy** in its app or by the **Owner** for it. The same rules decide both: the price shown must still match the **Quote**, and the **Students** must fit a new **Package**. Only the wording and the way it is paid differ.
_Avoid_: Order, checkout

**Assessment Credits**:
The quota of **Attempts** an **Academy** can use across its **Assessments**; granted by its **Package** and **Add-ons**, with one credit spent per student sitting and unused credits cleared on renewal.
_Avoid_: Quota, tokens

**Limit Override**:
A manual adjustment by the **Owner** to an **Academy**'s student limit, **Assessment Credits**, or plan end date, recorded with a reason and undoable for the latest change per field.
_Avoid_: Manual override, exception

**Payment**:
A record of money owed or received from an **Academy** (or for a **Competition**), settled either manually by the **Owner**, via a **Payment link**, or on Razorpay's checkout in the Academy app.
_Avoid_: Transaction, invoice

**Receipt**:
The proof of one paid **Payment**, numbered `MT-R-` and the payment's number. The **Owner** prints it on the website; the **Academy** downloads it as a PDF in its app.
_Avoid_: Invoice, bill

**Payment link**:
A Razorpay-hosted page for paying one waiting **Payment** in full, opened by the **Academy** from the website, WhatsApp, email or the Academy app. The **Payment** counts as paid only when Razorpay tells us so.
_Avoid_: Checkout (that is paying inside the Academy app, with no link to send: ADR AOS26-0002), pay page

## Questions, Assessments and Progress

**Question**:
An arithmetic sum (`add_sub`, `multiply`, or `divide`) in the question bank tagged to one **Level**, verified by the server on save and copied into **Assessments** or **Papers** when used.
_Avoid_: Sum, problem, item

**Question bank**:
All the **Questions** for every **Level**, kept by the **Owner**. **Assessments** and competition **Papers** are drawn from it. While a **Competition** is open for registration, no level can drop below that competition's number of questions (D-59, D-79).
_Avoid_: Question pool, library

**Assessment**:
A timed test created and sent by an **Academy** to its **Students**, spending one **Assessment Credit** for each **Student** who takes it.
On screen: **Test** (app AD-33).
_Avoid_: Quiz, practice test

**Attempt**:
One **Student**'s sitting of an **Assessment** (or **Competition**), recording their score, accuracy, and time taken. It keeps the **Level** of the paper sat, and accuracy is right answers out of every question on that paper (D-83).
_Avoid_: Submission, try

**Missed**:
An **Assessment** that ended before the **Student** started their **Attempt**; it has no marks. For a **Competition** the word is **Absent**.
_Avoid_: Absent, not attempted

**Skipped**:
A **Question** the **Student** moved past without answering. They can come back to it until they hand in; left without an answer, it gets no mark (SD-5).
_Avoid_: Missed question, blank, unanswered

**Late answer**:
An answer given in time but received by the server after the time ran out, because the phone had no internet. It counts for an **Assessment** if it arrives within 10 minutes, and never for a **Competition** (SD-6).
_Avoid_: Offline answer, delayed submission

**Attempt review**:
One handed-in **Attempt** at an **Assessment** shown question by question: the sum, the answer given, the right answer, whether it was right, wrong or skipped (no answer), and the time spent, with totals by question type. An **Academy** sees only its own. It is the one place an **Academy** sees an **Assessment**'s questions, and only after the **Student** has handed in (AD-22, an exception to D-46).
_Avoid_: Paper view, answer sheet, result detail

**Promotion**:
A recorded change in a **Student**'s **Level**, capturing who changed it and why. When the **Owner** edits the Level on the website it is a correction, not a Promotion: it shows in the Level history, with no certificate and no message to the family, even when the Level goes up (D-86).
_Avoid_: Level-up, upgrade

**Reminder**:
An automatic or manual message sent for plan expiry, usage limits (`80%` or `100%`), login details, an **Assessment** (sent, or Remind), or a **Competition** (exam details, or its results are out). It goes on a channel: Email, WhatsApp, in-app or **Phone alert**. A plan or limit Reminder goes to the Academy by Email, WhatsApp and Phone alert; the Owner's Remind by Email and Phone alert.
_Avoid_: Alert, notification

**Phone alert**:
What Android shows on a phone when there is news: for a family in the Student app, for an **Academy** in the Academy app (plan and limits, **Competition** registration opened, unpaid entries, results out). It is a bonus: the news itself is always in the app, also for whoever said no to alerts. A failed one is not sent again.
_Avoid_: Push, notification

**Announcement**:
A message an **Academy** writes itself (a holiday, a fee reminder, an event), up to 500 characters, and sends to all its families or one Level's: the families of its Active students. It goes in-app, like an **In-app Reminder**, and each family's copy has its own row in Messages sent. It needs a running plan.
_Avoid_: Broadcast, notice, circular

**In-app Reminder** (the **Reminder**'s in-app channel):
A **Reminder** to a **Student**'s family that goes to the family's inbox in the Student app instead of by Email or WhatsApp, and is pushed to their phone when the phone has registered for pushes. Assessment sent and Remind go in-app only; the **Student** login (and Send login again) still goes by Email and WhatsApp, so a family without the app can log in the first time. There is no Email fallback. Each one has a row in Messages sent, which shows it as **Seen** once the family opens it in the Student app, and **Not seen** until then. If the push can't go (no key, no phone registered), the message still waits in the inbox and the action that sent it never fails.
_Avoid_: Notification, push message, in-app email
