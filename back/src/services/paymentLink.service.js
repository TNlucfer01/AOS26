// AOS26: Payment links (ADR AOS26-0002, issue #74). A Razorpay-hosted page
// for paying one waiting Payment in full. Abacus Online, not Razorpay,
// emails the link to the academy as soon as it is made, and the owner can
// send it again. The Payment counts as paid when Razorpay's webhook says so
// (payment.controller.js razorpayWebhook), or when we ask Razorpay and it says
// the link is paid (settleFromRazorpay), in case a webhook never came.

import { config } from '../config/env.js';
import { isOrder, razorpay, razorpayReady } from './razorpay.service.js';
import { AppError } from '../utils/httpError.js';
import { sendMessage } from './messaging.service.js';
import { cancelRazorpayLinks, paymentStore } from '../models/payment.model.js';

/** ₹1,234.50 style, as the website shows money. */
export function rupees(paise) {
  const value = paise / 100;
  return `₹${value.toLocaleString('en-IN', {
    minimumFractionDigits: Number.isInteger(value) ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
}

/**
 * Saves a new link on its payment. The payment may have been cancelled or
 * paid by hand while Razorpay was making the link, or the save may fail: then
 * the link is cancelled and never handed out, so nobody can pay on a link that
 * no payment knows about.
 */
async function keepLinkOrCancel(paymentId, link) {
  let kept = false;
  try {
    kept = await paymentStore.saveRazorpayLink(paymentId, link);
  } finally {
    if (!kept) await cancelRazorpayLinks([link.id]);
  }
  if (!kept) {
    throw new AppError(
      409,
      'NOT_PENDING',
      'This payment changed while its link was being made, so the link was cancelled. Refresh to see it.',
    );
  }
}

/**
 * Opens a new payment together with its link: the one way in for a first
 * payment, a renewal or package change, an add-on and a competition fee.
 * `open` opens the waiting payment and returns its row; `what` is a line, or
 * a function that makes one from the row. Returns { payment, link } with the
 * link saved, or throws with no payment left waiting and no link left open.
 * `fromApp`: the Academy app opens the link, so paying it goes back to the app.
 * `inApp`: the app can show Razorpay's checkout, so it gets an order, not a link.
 */
export async function openWithPaymentLink({ open, academy, what, fromApp = false, inApp = false }) {
  const payment = await open();
  try {
    const line = typeof what === 'function' ? what(payment) : what;
    const link = await makePaymentLink(payment, academy, line, { fromApp, inApp });
    return { payment, link };
  } catch (err) {
    // No link, so nothing can be paid: don't leave a payment waiting.
    await paymentStore.linkNotMade(payment.id);
    throw err;
  }
}

/**
 * Makes the Razorpay link for a payment that is already waiting and saves it
 * on the payment. Returns { id, url }. `what` is the line Razorpay shows,
 * e.g. "Renew · Standard". If there is no link in the end, the payment keeps
 * waiting: the owner can try again or mark it paid by hand.
 */
export async function makePaymentLink(payment, academy, what, { fromApp = false, inApp = false } = {}) {
  const link = await razorpay[inApp ? 'createOrder' : 'createLink']({
    paymentId: Number(payment.id),
    amountPaise: payment.amount_paise,
    description: `${academy.name}: ${what}`,
    academy: { name: academy.name, email: academy.email, phone: academy.phone },
    fromApp,
  });
  await keepLinkOrCancel(payment.id, link);
  return link;
}

/**
 * What the Academy app gets to pay with: a link's page, or for an order the
 * options it hands to Razorpay's checkout as they are. The key id is public.
 */
export function payLinkOut({ paymentId, amountPaise, link, academy, what }) {
  const out = { paymentId: Number(paymentId), url: link.url, amountPaise: Number(amountPaise) };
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

/**
 * Emails a payment link to the academy. The message is logged in the
 * academy's Emails and history tab as "Message from you", since the owner
 * sends it. Returns { channel, to, status: 'sent' | 'failed' | 'skipped', error? }.
 */
export async function emailPaymentLink(academy, payment, { url, what }) {
  const text =
    `Hello ${academy.owner_name},\n\n` +
    `Please pay ${rupees(payment.amount_paise)} for ${academy.name} (${what}) on this Razorpay page:\n\n` +
    `${url}\n\n` +
    `The link doesn't expire, so you can pay whenever suits you.\n\nMarkitech`;
  return sendMessage({
    channel: 'email',
    to: academy.email,
    subject: 'Your Abacus Online payment link',
    text,
    trigger: 'owner_message',
    academyId: Number(academy.id),
  });
}

/**
 * Cancels a waiting payment's Razorpay link before the payment is marked paid
 * by hand or cancelled, so it can't also be paid online. If Razorpay refuses,
 * the link may have been paid already: then the payment is settled as paid.
 * Either way what the owner asked for must not go on, so this throws.
 */
export async function cancelLinkOrRefuse(payment) {
  if (!payment.razorpay_link_id) return;
  try {
    await razorpay.cancelLink(payment.razorpay_link_id);
  } catch (err) {
    if (await settleFromRazorpay(payment)) {
      throw new AppError(
        409,
        'NOT_PENDING',
        'The academy has just paid this on Razorpay, so it is marked as paid now.',
      );
    }
    throw new AppError(
      409,
      'LINK_NOT_CANCELLED',
      `The Razorpay link couldn't be cancelled, so it may have been paid already. Check Razorpay, then refresh. (${err.message})`,
    );
  }
}

/**
 * Asks Razorpay whether a waiting payment's link was paid, and settles the
 * payment if so, exactly as the webhook would (once, through the Payment
 * module). The webhook stays the main way; this catches one that never came.
 * Returns true when the payment is settled now. Never throws: if Razorpay
 * can't be reached, the payment just keeps waiting.
 */
export async function settleFromRazorpay(payment) {
  if (payment?.status !== 'pending' || !payment.razorpay_link_id || !razorpayReady()) return false;
  let link;
  try {
    link = await razorpay.fetchLink(payment.razorpay_link_id);
  } catch (err) {
    console.error(`Razorpay link ${payment.razorpay_link_id} not checked: ${err.message}`);
    return false;
  }
  if (link?.status !== 'paid') return false;
  const result = await paymentStore.recordRazorpayPaid({
    linkId: payment.razorpay_link_id,
    razorpayPaymentId: link.paymentId,
    razorpayOrderId: link.orderId,
    amountPaise: link.amountPaise,
  });
  return result !== 'unknown' && result !== 'mismatch';
}
