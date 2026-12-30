AOS26

---
status: accepted
date: 2026-12-16
---

# Academies pay through Razorpay Payment links, not Standard Checkout, for now

Razorpay offers two ways to take a payment: a **Payment link** (a page Razorpay hosts) and Standard Checkout (a payment window opened inside our own page, with an order we create and a signature we check in the browser). We stay with Payment links for every online **Payment**: renewals, **Package** changes, **Add-ons** and **Competition** fees. Why: academies don't sign in to the Markitech website (the **Owner** is its only user, D-18), and the Academy app isn't built yet. A link works from WhatsApp, email and the Flutter app alike, and the code for it already exists. Standard Checkout would need either a new public pay page on the website or Razorpay's Flutter plugin in the app, for no gain the academies need today.

## Considered options

- **Payment link (chosen):** already built, opens anywhere, and the **Payment** is marked paid only by Razorpay's signed webhook.
- **AOS26 pay page with Standard Checkout:** our own branding and the **Quote** on screen, but new code, a page anyone with the link can open, and a second way to mark a **Payment** paid that has to agree with the webhook.
- **Checkout inside the Academy app:** uses Razorpay's Flutter plugin, not web Checkout, and waits for the app. The Academy app spec lists in-app checkout as out of scope.

## Agreed details (2026-12-16)

- A new **Academy**'s first **Payment** can be paid by **Payment link** too, not only marked paid by hand. Its plan and login start once Razorpay says it is paid.
- The link is emailed to the **Academy**, and the **Owner** can also copy it and share it any other way.
- Links don't expire. A link is cancelled when its **Payment** is marked paid by hand, or, for a **Competition** fee, when registration closes.
- Abacus Online sends the link email itself (not Razorpay), so it shows in the **Academy**'s Emails and history. It goes as soon as the **Owner** makes the link, and "Send again" resends it. If email isn't set up, the link is still made and the **Owner** shares it by hand.
- For a first **Payment** by link, the **Owner** chooses the **Package**, months and total exactly as when marking it paid by hand, then sends the link in place of marking it paid.
- When Razorpay says a first **Payment** is paid, nobody is on screen to see the new password, so the login is emailed to the **Academy** automatically. "Send login" stays for when they lose it.
- The **Owner** can cancel a waiting **Payment**. Its link is cancelled on Razorpay first, so it can't be paid after, and then a correct **Payment** and link can be made.

## Changed 2026-12-26: the Academy app uses Razorpay's checkout

After paying on a link the phone's browser didn't go back to the Academy app by itself, so the app now opens Razorpay's checkout (their Flutter plugin). The **Owner**'s links, and Academy apps from before this, stay as above.

- The app sends `inApp: true`, and gets an order for its waiting **Payment** instead of a link. The order's id (`order_...`) is kept in `razorpay_link_id`, so it settles, once, through the same step.
- The app's word that it paid is never trusted: the server asks Razorpay, or gets `order.paid` from the webhook.
- Razorpay can't cancel an order. One paid after the **Payment** was cancelled, replaced or marked paid by hand gets a "Needs a look" note. That needs the `order.paid` event turned on in the Razorpay Dashboard.
- A **Payment** with an order can't get a link as well, so it isn't paid twice.

## Consequences

- To take real online payments, the Razorpay keys and webhook secret go in Render's settings, and the webhook is set up in the Razorpay Dashboard. No code change is needed for that.
- The server keeps pricing every **Payment** (D-76): a link is always for the **Payment**'s own amount, never an amount the browser or app sends.
- If we add Checkout later, it should open a Razorpay order for an existing **Payment** and settle through the same once-only step the webhook uses, so a payment can't be counted twice.
