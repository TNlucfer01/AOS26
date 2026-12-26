// AOS26: Razorpay, for paying online by payment link (ADR AOS26-0002).
//
// How it works:
// 1. The owner makes a payment that waits: a first payment, renewal,
//    package change or add-on.
// 2. "Razorpay link" asks Razorpay for a payment link for that exact amount
//    (Payment Links API). Abacus Online emails it to the academy
//    (services/paymentLink.service.js), and the owner can also copy it.
// 3. The academy pays on Razorpay's own page.
// 4. Razorpay calls our webhook (/api/public/razorpay/webhook). We check the
//    signature (so nobody can fake a "paid" message), then mark the payment
//    paid and add the plan or add-on, once. In case a webhook never comes,
//    opening a waiting payment (app or website) also asks Razorpay how its
//    link stands (fetchLink) and settles it the same way.
// Why payment links and not Checkout inside our own pages: the academy app
// doesn't exist yet, and a link works from WhatsApp or email today.
//
// Keys come from environment variables only (config/env.js).

import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { config } from '../config/env.js';
import { AppError } from '../utils/httpError.js';

const API = 'https://api.razorpay.com/v1';

/**
 * The demo data (utils/seedDemo.js) gives its Razorpay payments made-up link
 * ids that start with this. Razorpay never made them, so there is nothing
 * to cancel there.
 */
export const DEMO_LINK_PREFIX = 'plink_DEMO';

export function isDemoLink(linkId) {
  return typeof linkId === 'string' && linkId.startsWith(DEMO_LINK_PREFIX);
}

/**
 * Paid on Razorpay's checkout inside the Academy app, not on a link's page:
 * its order id (order_...) is kept where a link's id would be.
 */
export function isOrder(linkId) {
  return typeof linkId === 'string' && linkId.startsWith('order_');
}

export function razorpayReady() {
  return Boolean(config.razorpay.keyId && config.razorpay.keySecret);
}

/** Throws a clear 503 when the Razorpay keys aren't set on the server. */
export function assertRazorpayReady() {
  if (!razorpayReady()) {
    throw new AppError(
      503,
      'RAZORPAY_NOT_SET_UP',
      "Razorpay isn't set up yet. Add RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET on the server, or mark the payment paid by hand.",
    );
  }
}

async function call(path, body, method = 'POST') {
  assertRazorpayReady();
  const auth = Buffer.from(`${config.razorpay.keyId}:${config.razorpay.keySecret}`).toString('base64');
  let res;
  try {
    res = await razorpay.fetch(`${API}${path}`, {
      method,
      headers: { Authorization: `Basic ${auth}`, 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(20_000), // the apps give up after 60 seconds
      ...(method === 'GET' ? {} : { body: JSON.stringify(body ?? {}) }),
    });
  } catch {
    throw new AppError(502, 'RAZORPAY_UNREACHABLE', "Can't reach Razorpay right now. Try again in a minute.");
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const reason = data?.error?.description || 'Razorpay refused the request.';
    throw new AppError(502, 'RAZORPAY_ERROR', `Razorpay: ${reason}`, null, { razorpayStatus: res.status });
  }
  return data;
}

// Tests replace razorpay.fetch so no real request is made.
export const razorpay = {
  fetch: (...args) => fetch(...args),

  /**
   * A payment link for one waiting payment.
   * p = { paymentId, amountPaise, description, academy: { name, email, phone }, fromApp? }
   * fromApp: made in the Academy app, so the page after paying goes back to it.
   * Returns { id: 'plink_...', url }.
   */
  async createLink(p) {
    const data = await call('/payment_links', {
      amount: p.amountPaise,
      currency: 'INR',
      accept_partial: false,
      description: p.description.slice(0, 2048),
      // Razorpay takes each reference_id once per account, and two databases on
      // one account reach the same payment id, so a random part is added.
      reference_id: `aos26-payment-${p.paymentId}-${randomBytes(4).toString('hex')}`,
      customer: { name: p.academy.name, email: p.academy.email, contact: `+91${p.academy.phone}` },
      // We email the link ourselves (and the owner can copy it), so Razorpay doesn't.
      notify: { sms: false, email: false },
      reminder_enable: false,
      ...(config.appUrl
        ? {
            callback_url: `${config.appUrl}/api/public/razorpay/callback${p.fromApp ? '/app' : ''}`,
            callback_method: 'get',
          }
        : {}),
      notes: { aos26_payment_id: String(p.paymentId) },
    });
    return { id: data.id, url: data.short_url };
  },

  /**
   * An order for one waiting payment, paid on Razorpay's checkout inside the
   * Academy app. Returns { id: 'order_...', url: null }: there is no page to send.
   */
  async createOrder(p) {
    const data = await call('/orders', {
      amount: p.amountPaise,
      currency: 'INR',
      receipt: `aos26-payment-${p.paymentId}`,
      // Take the money at once; without this the account's setting decides.
      payment: {
        capture: 'automatic',
        capture_options: {
          automatic_expiry_period: 12,
          manual_expiry_period: 7200,
          refund_speed: 'normal',
        },
      },
      notes: { aos26_payment_id: String(p.paymentId) },
    });
    return { id: data.id, url: null };
  },

  /**
   * Cancels a link, e.g. when the owner marks the payment paid by hand.
   * A demo link was never made on Razorpay, so it counts as cancelled
   * without asking Razorpay (which may not even be set up).
   * Razorpay can't cancel an order. An unpaid one counts as cancelled, and if
   * it is paid later recordRazorpayPaid flags it for the owner.
   */
  async cancelLink(linkId) {
    if (isDemoLink(linkId)) return { id: linkId, status: 'cancelled' };
    if (isOrder(linkId)) {
      if ((await this.fetchLink(linkId)).status === 'paid') {
        throw new AppError(409, 'ORDER_PAID', 'Razorpay: this order is already paid.');
      }
      return { id: linkId, status: 'cancelled' };
    }
    return call(`/payment_links/${encodeURIComponent(linkId)}/cancel`);
  },

  /**
   * Asks Razorpay how a link stands, so a payment doesn't wait on the webhook
   * alone. Returns { status, amountPaise, paymentId, orderId }, or null for a
   * demo link (Razorpay never made it).
   */
  async fetchLink(linkId) {
    if (isDemoLink(linkId)) return null;
    if (isOrder(linkId)) {
      const { items = [] } = await call(`/orders/${encodeURIComponent(linkId)}/payments`, null, 'GET');
      const taken = items.find((p) => p.status === 'captured');
      return {
        status: taken ? 'paid' : 'created',
        amountPaise: taken?.amount ?? 0,
        paymentId: taken?.id ?? null,
        orderId: linkId,
      };
    }
    const data = await call(`/payment_links/${encodeURIComponent(linkId)}`, null, 'GET');
    const payments = Array.isArray(data.payments) ? data.payments : [];
    const paid = payments.find((p) => p.status === 'captured') ?? payments[0];
    return {
      status: data.status,
      amountPaise: data.amount_paid,
      paymentId: paid?.payment_id ?? null,
      orderId: data.order_id ?? null,
    };
  },
};

/**
 * True when the webhook body really came from Razorpay: the
 * X-Razorpay-Signature header must be the HMAC-SHA256 of the raw body with
 * our webhook secret. timingSafeEqual stops a timing attack.
 */
export function webhookSignatureValid(rawBody, signature) {
  if (!config.razorpay.webhookSecret || !rawBody || typeof signature !== 'string') return false;
  const expected = createHmac('sha256', config.razorpay.webhookSecret).update(rawBody).digest('hex');
  const a = Buffer.from(expected);
  const b = Buffer.from(signature);
  return a.length === b.length && timingSafeEqual(a, b);
}
