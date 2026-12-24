AOS26

# Bugs found in the Chrome test, 24 Dec 2026

Found by clicking through the owner website on a local copy with demo data. 1 and 2 were fixed in PR #201, the others with the integration test below.

## Serious
- [x] **1. Send login skips approval.** On a "Waiting approval" student it makes a working password, and the student can log in to the Student app API without being approved.
  - See it: Students > Status "Waiting approval" > Send login > Make new password, then log in with that roll number and password.
  - Where: `giveNewLogin` in `back/src/services/student.lifecycle.js` never checks the student's status. The Academy app's Send login uses it too. `studentAccess` in `back/src/services/student.access.js` refuses only archived students and paused logins.

## Medium
- [x] **2. Send login works on an archived student.** It makes a new password (and would send it), but an archived student isn't allowed to log in. Same cause as 1.
- [x] **3. Wrong words in Send login for a student.** It says "Email (owner email above)" and "WhatsApp (owner WhatsApp above)". Where: `front/src/components/SendByField.jsx`, written for Add academy.

## Small (how it looks)
- [x] **4. Filter labels overlap their value** ("Academy" and "Purpose"), on Payments, Assessments, Students and a competition. Where: `front/src/components/ui/Select.jsx` leaves a fixed space (`pl-16`) that only fits short labels.
- [x] **5. Row buttons are cut off at 1280 px wide**: Edit on Academies, Cancel payment on the Dashboard. You have to scroll the table sideways.
- [x] **6. The Dashboard's renewals table has no visible title.** "Renewals due" is only its caption.
- [x] **7. Some status badges are stretched** across their column: the Dashboard's renewals table, and an academy's Emails and history tab.
- [x] **8. New competition starts with today at 09:00**, which is refused after 9 am ("Exam must open in the future").
- [x] **9. On a phone the menu fills the whole first screen**, so every page needs a scroll first.

# Bugs found in the integration test, 24 Dec 2026

Found by running the website, the API, both apps and Razorpay (test mode) together on a local copy of the database.

## Serious
- [x] **10. In the Academy app, a move to a smaller package always failed** with "Something went wrong on our side".
  - Why: the move costs nothing and is saved as a paid payment of ₹0. The database rule `payments_manual_paid_check` wanted an owner on every paid "manual" payment, and here the academy did it itself.
  - Fixed by `back/migrations/027_free_change_without_owner.sql`. It runs on the live database when it is merged to `main`.
- [x] **11. The last student place could be given twice** when two students were added at the same moment. Where: `assertSeat` in `back/src/models/student.model.js`.
- [x] **12. Names in Tamil, Hindi and other Indian letters were refused**, because vowel signs were not counted as letters. Where: `student.controller.js` and `StudentDialog.jsx`.

## Medium
- [x] **13. Wrong values gave a server error (500)** on 94 routes, for example an id that is too big. They now get a clean 400 or 404. Where: `errorHandler.js`, `idParam`.
- [x] **14. An assessment never remembered who made it** (`created_by` was always empty).
- [x] **15. Payments, filter "By hand", also showed payments nobody had paid yet.**
- [x] **16. The payments list stayed on "Waiting"** after "Payment details" found out that Razorpay had the money.
- [x] **17. Academy app: a test closed early showed its planned end time**, not when it was closed. Fixed in both repos: the results answer now has `closedAt`.

## Small
- [x] **18. Payments and an academy's page were wider than a phone.**
- [x] **19. "1 students", "1 slots", "1 questions"** and the like, on the website, in messages and in both apps.
- [x] **20. A file that is no picture could be saved as an academy's logo** if its name ended in .png.

## Low risk, fixed on 25 Dec
- [x] **21. Two "Promote" requests at the same moment move a student up two levels.** The app's button blocks a double press, so it needs two phones, or a second try after a slow answer.
  Fix: the server refuses to promote a student again within 2 minutes, and says so. Undo, then Promote still works.
- [x] **22. Three "Buy add-on" requests at the same moment make three waiting payments.** Same: the button blocks it. A second "Renew" was refused while the first link was being made.
  Fix: the server opens one payment at a time for each academy, so every press gets the same link.
- [x] **23. "Cancel payment" right after Razorpay got the money** is refused, and only says to refresh.
  Fix: the server asks Razorpay, marks the payment paid and says so. "Mark as paid" does the same.
- [x] **24. Credit history says "Plan started" for a package change too.**
  Fix: it says "Package changed", for old rows too.

## Not tested
Real emails and WhatsApp, phone alerts, both apps on a real phone (they ran in Chrome), Razorpay's own message to our server (it can't reach a local PC), and the live site.
