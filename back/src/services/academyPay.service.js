// AOS26: how an Academy pays online in its app, the same for everything it can
// buy there: a renewal, a Package change, an Add-on and Competition fees.
//
// Pressing Pay again never makes a second payment for the same thing:
// 1. Payments of one Academy are opened one at a time.
// 2. One still waiting is checked with Razorpay first. If it was paid, it is
//    settled and the new one is refused.
// 3. The same purchase gets its link or order again. For anything else, the
//    database decides: a waiting plan payment stops another one, a new Add-on
//    is opened beside it, and a new Competition fee replaces the old one.
//
// The callers decide what may be bought and at what price; this module only
// opens the payment and says what the app must open to pay it.

import { inTransaction } from '../config/db.js';
import { config } from '../config/env.js';
import { lockCompetition } from '../models/competition.model.js';
import { openCompetitionFee, waitingFeePayments } from '../models/competitionPayment.model.js';
import { cancelRazorpayLinks, paymentStore } from '../models/payment.model.js';
import { planStore } from '../models/plan.model.js';
import { AppError } from '../utils/httpError.js';
import { assertCompetitionCan } from './competition.standing.js';
import { openWithPaymentLink, settleFromRazorpay } from './paymentLink.service.js';
import { isOrder, razorpayReady } from './razorpay.service.js';
import { paymentWords } from './words.js';

/**
 * Pays for a plan purchase (from plan.purchase.js: renew, change or add-on).
 * `inApp`: this app can show Razorpay's checkout; an older one gets a link.
 * Returns { paymentId, url, amountPaise, checkout? } for the app to open.
 */
export function payForPlan(academy, purchase, { inApp }) {
  const academyId = Number(academy.id);
  return pay(academy, {
    inApp,
    what: paymentWords,
    findWaiting: async () => {
      const waiting =
        purchase.purpose === 'addon'
          ? await paymentStore.waitingAddon(academyId, purchase.addonId)
          : await paymentStore.waitingPlan(academyId);
      return waiting ? [await planStore.findPayment(waiting.id)] : [];
    },
    isSame: (w) => samePurchase(w, purchase),
    open: async () => {
      try {
        return await planStore.findPayment(await planStore.createPayment({ ...purchase, ownerId: null }));
      } catch (err) {
        if (err.code !== 'PENDING_EXISTS') throw err;
        throw new AppError(
          409,
          'PENDING_EXISTS',
          'You already have a renewal or package change waiting for payment. Pay that one, or ask Markitech to cancel it.',
        );
      }
    },
  });
}

/** Pays the fee of these unpaid Registrations of the Academy. Returns what payForPlan does. */
export function payCompetitionFee(academy, comp, regIds, { inApp }) {
  const academyId = Number(academy.id);
  const count = new Set(regIds).size;
  return pay(academy, {
    inApp,
    what: () => `${comp.name} (${count} ${count === 1 ? 'student' : 'students'})`,
    findWaiting: () => waitingFeePayments(academyId, regIds),
    // Exactly these Registrations, at today's fee.
    isSame: (w) =>
      w.picked === count &&
      w.registrations_count === count &&
      Number(w.amount_paise) === count * Number(comp.fee_per_student_paise),
    open: async () => {
      const { paymentId, amountPaise, oldLinkIds } = await inTransaction(async (client) => {
        // Asked again with the row locked: it may have closed while Razorpay answered.
        const locked = await lockCompetition(client, comp.id);
        assertCompetitionCan(locked, 'pay');
        return openCompetitionFee(client, { academyId, comp: locked, regIds });
      });
      await cancelRazorpayLinks(oldLinkIds);
      return { id: paymentId, amount_paise: amountPaise };
    },
  });
}

/**
 * A Package change can wait as an upgrade or a downgrade; a renewal is never the
 * same as a change. It must also give the same: the Owner can edit what a Package
 * or Add-on holds and leave its price, and the old link sells the old contents.
 */
function samePurchase(waiting, purchase) {
  return (
    (waiting.purpose === 'renew') === (purchase.purpose === 'renew') &&
    Number(waiting.package_id ?? 0) === Number(purchase.packageId ?? 0) &&
    Number(waiting.months ?? 0) === Number(purchase.months ?? 0) &&
    Number(waiting.amount_paise) === purchase.amountPaise &&
    waiting.sold_students === purchase.gives.students &&
    waiting.sold_credits === purchase.gives.credits
  );
}

async function pay(academy, { inApp, what, findWaiting, isSame, open }) {
  if (!razorpayReady()) throw new AppError(503, 'RAZORPAY_NOT_SET_UP', 'Online payment is not set up.');
  return inTurn(Number(academy.id), async () => {
    const waiting = await findWaiting();
    let settled = false;
    for (const w of waiting) if (await settleFromRazorpay(w)) settled = true;
    if (settled) {
      throw new AppError(409, 'ALREADY_PAID', 'This was already paid on Razorpay. Refresh to see it.');
    }
    const same = waiting.find((w) => isSame(w) && canOpen(w, inApp));
    if (same) {
      const link = { id: same.razorpay_link_id, url: same.razorpay_link_url };
      return payLinkOut({ payment: same, link, academy, what: what(same) });
    }
    const { payment, link } = await openWithPaymentLink({ open, academy, what, fromApp: true, inApp });
    return payLinkOut({ payment, link, academy, what: what(payment) });
  });
}

/**
 * What the app opens to pay a payment that is still waiting (its row from
 * planStore.findPayment), or null. So the academy can pay it after closing the
 * app, or from another phone.
 */
export function waitingPayLink(payment, academy) {
  if (payment.status !== 'pending' || !payment.razorpay_link_id) return null;
  const link = { id: payment.razorpay_link_id, url: payment.razorpay_link_url ?? null };
  return payLinkOut({ payment, link, academy, what: paymentWords(payment) });
}

/** An older app opens only a link: it doesn't know Razorpay's checkout. */
function canOpen(waiting, inApp) {
  return Boolean(waiting.razorpay_link_url) || (inApp && isOrder(waiting.razorpay_link_id));
}

// shortcut: one server process only (Render runs one); with more, take turns in the database.
const openingFor = new Map(); // academy id -> the payment it is opening now

/** Runs these one at a time for each Academy, so the second Pay finds the first one's link. */
async function inTurn(academyId, open) {
  const before = openingFor.get(academyId);
  const mine = (async () => {
    await before?.catch(() => {});
    return open();
  })();
  openingFor.set(academyId, mine);
  try {
    return await mine;
  } finally {
    if (openingFor.get(academyId) === mine) openingFor.delete(academyId);
  }
}

/**
 * What the app gets to pay with: a link's page, or for an order the options it
 * hands to Razorpay's checkout as they are. The key id is public.
 */
function payLinkOut({ payment, link, academy, what }) {
  const out = { paymentId: Number(payment.id), url: link.url, amountPaise: Number(payment.amount_paise) };
  if (!isOrder(link.id)) return out;
  return {
    ...out,
    checkout: {
      key: config.razorpay.keyId,
      order_id: link.id,
      amount: out.amountPaise,
      currency: 'INR',
      name: 'Abacus Online',
      description: what.slice(0, 255),
      prefill: { contact: `+91${academy.phone}`, email: academy.email },
    },
  };
}
