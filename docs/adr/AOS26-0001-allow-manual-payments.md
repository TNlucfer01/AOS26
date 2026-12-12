AOS26

---
status: accepted
supersedes: D-31 (design/AOS26-00-overview.md)
---

# Allow manual payments alongside Razorpay

D-31 said "no manual payments for now": every payment had to go through Razorpay. During the release 1 build we reversed that. The owner can now also mark a payment as paid by hand (cash, UPI or bank transfer), with an optional reference, note and proof picture. Why: some academies pay outside Razorpay, and the owner needs those payments to count toward the plan and toward "Money this month".

## Consequences

- "Money this month" and the Payments list include both Razorpay and manual payments (this brings back the idea of D-25).
- A manual payment is always recorded as **paid**, with a date and the owner who recorded it. Razorpay payments can be pending.
- D-20 still holds: academies self-register, and online payment is the default path.
