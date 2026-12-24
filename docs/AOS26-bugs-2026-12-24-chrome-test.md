AOS26

# Bugs found in the Chrome test, 24 Dec 2026

Found by clicking through the owner website on a local copy with demo data. None are fixed yet.

## Serious
- [ ] **1. Send login skips approval.** On a "Waiting approval" student it makes a working password, and the student can log in to the Student app API without being approved.
  - See it: Students > Status "Waiting approval" > Send login > Make new password, then log in with that roll number and password.
  - Where: `giveNewLogin` in `back/src/services/student.lifecycle.js` never checks the student's status. The Academy app's Send login uses it too. `studentAccess` in `back/src/services/student.access.js` refuses only archived students and paused logins.

## Medium
- [ ] **2. Send login works on an archived student.** It makes a new password (and would send it), but an archived student isn't allowed to log in. Same cause as 1.
- [ ] **3. Wrong words in Send login for a student.** It says "Email (owner email above)" and "WhatsApp (owner WhatsApp above)". Where: `front/src/components/SendByField.jsx`, written for Add academy.

## Small (how it looks)
- [ ] **4. Filter labels overlap their value** ("Academy" and "Purpose"), on Payments, Assessments, Students and a competition. Where: `front/src/components/ui/Select.jsx` leaves a fixed space (`pl-16`) that only fits short labels.
- [ ] **5. Row buttons are cut off at 1280 px wide**: Edit on Academies, Cancel payment on the Dashboard. You have to scroll the table sideways.
- [ ] **6. The Dashboard's renewals table has no visible title.** "Renewals due" is only its caption.
- [ ] **7. Some status badges are stretched** across their column: the Dashboard's renewals table, and an academy's Emails and history tab.
- [ ] **8. New competition starts with today at 09:00**, which is refused after 9 am ("Exam must open in the future").
- [ ] **9. On a phone the menu fills the whole first screen**, so every page needs a scroll first.

## Not tested
Real emails, WhatsApp and Razorpay, printing, picture uploads, a successful password change, and the live site.
