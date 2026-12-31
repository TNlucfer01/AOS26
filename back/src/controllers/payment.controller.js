// AOS26: payments after they are opened (M06 Payments page, the academy page's
// Payments tab). Owner only, except the Razorpay webhook. What a purchase costs
// and may be is in plan.controller.js; how a payment settles is in payment.model.js.
//
//   GET  /api/owner/academies/:id/payments         Payments tab
//   GET  /api/owner/payments                       Payments page (filters, pages)
//   GET  /api/owner/payments/export.csv            the same as a CSV file
//   POST /api/owner/payments                       D-25 record a payment by hand
//   GET  /api/owner/payments/:id                   D-26 payment details
//   POST /api/owner/payments/:id/mark-paid         D-24 mark a waiting payment paid
//   POST /api/owner/payments/:id/razorpay-link     a Razorpay link for a waiting payment, emailed
//   POST /api/owner/payments/:id/send-link         email the link again ("Send again")
//   POST /api/owner/payments/:id/cancel            "Cancel payment" on a waiting payment
//   POST /api/public/razorpay/webhook              Razorpay says a link was paid
//
// Both ways of paying stay possible (12 Dec): marked paid by hand, or paid
// online through Razorpay. Each payment shows which.

import { AppError } from '../utils/httpError.js';
import { idParam, isoDate } from '../utils/validate.js';
import { academyParam, choiceParam, pageParams, searchParam } from '../utils/listParams.js';
import { sendCsv } from '../utils/csv.js';
import { sortParam } from '../utils/sort.js';
import { indiaDay, todayInIndia } from '../utils/indiaTime.js';
import { paidInput } from '../utils/paymentInput.js';
import { planStore } from '../models/plan.model.js';
import { needsLookReason, paymentStore } from '../models/payment.model.js';
import { isOrder, razorpayReady, webhookSignatureValid } from '../services/razorpay.service.js';
import {
  cancelLinkOrRefuse,
  emailPaymentLink,
  makePaymentLink,
  settleFromRazorpay,
} from '../services/paymentLink.service.js';
import { paymentActions, paymentOut, receiptNumber } from '../services/payment.view.js';
import { sellAddon } from '../services/plan.sale.js';
import { messageResultOut } from '../services/messageResult.js';
import { PAID_BY_WORDS, paymentWords, wordsFor } from '../services/words.js';
import { academyOr404 } from './academyOr404.js';

const PAGE_SIZE = 25;

function paymentFilters(q) {
  return {
    search: searchParam(q),
    academyId: academyParam(q),
    method: choiceParam(q.method, ['manual', 'razorpay']),
    status: choiceParam(q.status, ['pending', 'paid', 'needs_look', 'failed']),
    purpose: choiceParam(q.purpose, ['packages', 'addons', 'competition_fee']),
    sort: sortParam(q),
  };
}

const sumPaise = (points) => points.reduce((sum, p) => sum + p.paise, 0);

export async function listPayments(req, res) {
  const { page, pageSize, limit, offset } = pageParams(req.query, PAGE_SIZE);
  const filters = paymentFilters(req.query);
  const [result, last30] = await Promise.all([
    planStore.listPayments({ ...filters, limit, offset }),
    // The chart's own 30 days and academy, so the two agree.
    planStore.revenue({ ...revenueRange({ range: '30d' }), academyId: filters.academyId }),
  ]);
  res.json({
    payments: result.rows.map(paymentOut),
    total: result.total,
    page,
    pageSize,
    receivedLast30DaysPaise: sumPaise(last30.points),
    razorpayReady: razorpayReady(),
  });
}

// Revenue chart ranges (Figma S-09): 7 days, 30 days (default), 3 months,
// 12 months, or custom dates. Up to 62 days shows one bar a day; longer
// ranges show one bar a month.
const RANGE_DAYS = { '7d': 7, '30d': 30, '3m': 91, '12m': 365 };

function addDays(isoDay, days) {
  const d = new Date(`${isoDay}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function revenueRange(q) {
  const range = q.range ?? '30d';
  let from;
  let to;
  if (range === 'custom') {
    from = isoDate(q.from, 'from', { label: 'From date' });
    to = isoDate(q.to, 'to', { label: 'To date' });
    if (from > to) throw new AppError(400, 'INVALID', 'The From date must be before the To date.', 'from');
    if (addDays(from, 366 * 3) < to) throw new AppError(400, 'INVALID', 'Choose 3 years or less.', 'from');
  } else {
    const days = RANGE_DAYS[range];
    if (!days) throw new AppError(400, 'INVALID', 'Choose 7d, 30d, 3m, 12m or custom.', 'range');
    to = todayInIndia();
    from = addDays(to, -(days - 1));
  }
  const spanDays = (new Date(to) - new Date(from)) / 86400000 + 1;
  return { range, from, to, bucket: spanDays <= 62 ? 'day' : 'month' };
}

export async function revenue(req, res) {
  const r = revenueRange(req.query);
  const academyId = req.query.academyId ? idParam(req.query.academyId, 'academy') : undefined;
  const { points, packagesPaise, addonsPaise } = await planStore.revenue({ ...r, academyId });
  const totalPaise = sumPaise(points);
  res.json({
    ...r,
    points,
    totalPaise,
    count: points.reduce((sum, p) => sum + p.count, 0),
    packagesPaise,
    addonsPaise,
    // The rest, so the parts always add up to the total.
    competitionFeesPaise: totalPaise - packagesPaise - addonsPaise,
  });
}

/** The same words as the badges on the Payments page (PaymentBadges.jsx, methodText). */
const METHOD_WORDS = { manual: 'By hand', razorpay: 'Razorpay' };
const PAYMENT_CSV_WORDS = { pending: 'Waiting', paid: 'Paid', failed: 'Failed' };

export async function exportPayments(req, res) {
  const { rows } = await planStore.listPayments(paymentFilters(req.query));
  sendCsv(
    res,
    'aos26-payments.csv',
    [
      ['Date', (r) => indiaDay(r.paid_at ?? r.created_at)],
      ['Academy', (r) => r.academy_name],
      ['Purpose', (r) => paymentWords(r)],
      ['Base (Rs)', (r) => (r.base_amount_paise != null ? (r.base_amount_paise / 100).toFixed(2) : '')],
      ['GST 18% (Rs)', (r) => (r.gst_paise != null ? (r.gst_paise / 100).toFixed(2) : '')],
      ['Amount (Rs)', (r) => (r.amount_paise / 100).toFixed(2)],
      // Saved as manual until it gets a link, so unpaid it says nothing.
      ['Method', (r) => (r.method === 'manual' && r.status !== 'paid' ? '' : METHOD_WORDS[r.method])],
      ['Paid by', (r) => wordsFor(PAID_BY_WORDS, r.paid_by)],
      ['Status', (r) => (needsLookReason(r) === null ? PAYMENT_CSV_WORDS[r.status] : 'Paid, needs a look')],
      ['Reference', (r) => r.razorpay_payment_id ?? r.reference],
      ['Note', (r) => r.note],
    ],
    rows,
  );
}

export async function listAcademyPayments(req, res) {
  const id = idParam(req.params.id, 'academy');
  await academyOr404(id);
  const result = await planStore.listPayments({ academyId: id });
  res.json({
    payments: result.rows.map(paymentOut),
    paidPaise: result.paidPaise,
    razorpayReady: razorpayReady(),
  });
}

export async function getPayment(req, res) {
  const id = idParam(req.params.id, 'payment');
  let detail = await planStore.findPaymentDetail(id);
  if (!detail) throw new AppError(404, 'NOT_FOUND', 'No such payment.');
  // A waiting link may be paid even if Razorpay's webhook never came: ask it.
  if (await settleFromRazorpay(detail.payment)) detail = await planStore.findPaymentDetail(id);
  const p = detail.payment;
  res.json({
    payment: {
      ...paymentOut(p),
      receiptNo: receiptNumber(p),
      recordedBy: p.recorded_by_name ?? null,
      proofImage: p.proof_image ?? null, // only here, not in lists: it can be big
      updatedAt: p.updated_at,
    },
    academy: {
      id: Number(p.academy_id),
      name: p.academy_name,
      ownerName: p.academy_owner_name,
      phone: p.academy_phone,
      email: p.academy_email,
      address: p.academy_address,
    },
    // What the payment gave the academy, once applied.
    plan: detail.plan && {
      packageName: detail.plan.package_name,
      months: detail.plan.months,
      startsAt: detail.plan.starts_at,
      endsAt: detail.plan.ends_at,
    },
    creditsAdded: detail.creditsAdded,
  });
}

/** If a Razorpay link was made for it, cancel the link first, so it can't also be paid online. */
async function cancelLinkFirst(payment) {
  if (!payment.razorpay_link_id) return;
  await cancelLinkOrRefuse(payment);
  // An order's id stays, so one paid later is still found and flagged.
  if (!isOrder(payment.razorpay_link_id)) await paymentStore.clearRazorpayLink(payment.id);
}

/** Marks a waiting payment paid by hand, however the owner got to it. */
async function settleByHand(payment, paidBody, ownerId) {
  if (payment.status !== 'pending') {
    throw new AppError(409, 'NOT_PENDING', 'This payment is no longer waiting. Refresh to see it.');
  }
  const paid = paidInput(paidBody);
  await cancelLinkFirst(payment);
  await paymentStore.markPaid(Number(payment.id), { ...paid, ownerId });
  return planStore.findPayment(payment.id);
}

export async function markPaid(req, res) {
  const payment = await planStore.findPayment(idParam(req.params.id, 'payment'));
  if (!payment) throw new AppError(404, 'NOT_FOUND', 'No such payment.');
  res.json({ payment: paymentOut(await settleByHand(payment, req.body, req.user.id)) });
}

/**
 * D-25 Record a payment by hand from the Payments page. It is either for
 * a waiting payment (paymentId) or a new add-on (addonId).
 */
export async function recordPayment(req, res) {
  const b = req.body ?? {};
  const academyId = Number.isInteger(b.academyId) ? b.academyId : null;
  if (!academyId) throw new AppError(400, 'REQUIRED', 'Choose an academy.', 'academyId');
  const academy = await academyOr404(academyId);
  if (Number.isInteger(b.paymentId)) {
    const payment = await planStore.findPayment(b.paymentId);
    if (!payment || Number(payment.academy_id) !== academyId || payment.status !== 'pending') {
      throw new AppError(400, 'REQUIRED', 'Choose what it pays for.', 'for');
    }
    res.json({ payment: paymentOut(await settleByHand(payment, b, req.user.id)) });
    return;
  }
  if (!Number.isInteger(b.addonId)) {
    throw new AppError(400, 'REQUIRED', 'Choose what it pays for.', 'for');
  }
  const payment = await sellAddon({
    academy,
    addonId: b.addonId,
    expectedAmountPaise: b.expectedAmountPaise,
    markPaid: b,
    ownerId: req.user.id,
  });
  res.status(201).json({ payment: paymentOut(payment) });
}

/** A waiting payment by id, or a clear error. */
async function waitingPayment(req) {
  const paymentId = idParam(req.params.id, 'payment');
  const payment = await planStore.findPayment(paymentId);
  if (!payment) throw new AppError(404, 'NOT_FOUND', 'No such payment.');
  if (payment.status !== 'pending')
    throw new AppError(409, 'NOT_PENDING', 'This payment is no longer waiting. Refresh to see it.');
  return payment;
}

/**
 * A Razorpay link for a waiting payment (ADR AOS26-0002). It is emailed to
 * the academy as soon as it is made; asked again, the same link comes back
 * and is not emailed again (that is "Send again").
 */
export async function makeRazorpayLink(req, res) {
  const payment = await waitingPayment(req);
  if (payment.razorpay_link_url) {
    res.json({ payment: paymentOut(payment), email: null }); // one link per payment
    return;
  }
  const { link: mayLink } = paymentActions(payment);
  if (!mayLink.ok) throw new AppError(409, mayLink.code, mayLink.reason);
  if (payment.amount_paise < 100) throw new AppError(400, 'TOO_SMALL', 'Razorpay needs at least ₹1.');
  const academy = await academyOr404(Number(payment.academy_id));
  const what = paymentWords(payment);
  const link = await makePaymentLink(payment, academy, what);
  const email = await emailPaymentLink(academy, payment, { url: link.url, what });
  res.json({ payment: paymentOut(await planStore.findPayment(payment.id)), email: messageResultOut(email) });
}

/** "Send again": emails a waiting payment's link to the academy once more. */
export async function sendLinkAgain(req, res) {
  const payment = await waitingPayment(req);
  if (!payment.razorpay_link_url) {
    throw new AppError(409, 'NO_LINK', 'This payment has no payment link yet. Make one first.');
  }
  const academy = await academyOr404(Number(payment.academy_id));
  const email = await emailPaymentLink(academy, payment, {
    url: payment.razorpay_link_url,
    what: paymentWords(payment),
  });
  res.json({ payment: paymentOut(payment), email: messageResultOut(email) });
}

/**
 * "Cancel payment" on a waiting payment. Its Razorpay link is cancelled
 * first, so it can't be paid online after this; if Razorpay already has the
 * money, the payment is marked paid instead. Competition fees keep their own rules (registrations close).
 */
export async function cancelPayment(req, res) {
  const payment = await waitingPayment(req);
  if (payment.purpose === 'competition_fee') {
    throw new AppError(
      409,
      'COMPETITION_FEE',
      'A competition fee is cancelled with its registrations, on the competition page.',
    );
  }
  await cancelLinkOrRefuse(payment);
  if (!(await paymentStore.cancelByOwner(payment.id))) {
    throw new AppError(409, 'NOT_PENDING', 'This payment was paid a moment ago. Refresh to see it.');
  }
  res.json({ payment: paymentOut(await planStore.findPayment(payment.id)) });
}

/**
 * Razorpay calls this when a payment link or an order is paid. No login: it is trusted
 * only through the signature. Always answers 200 for a real Razorpay call
 * (even one we ignore), so Razorpay doesn't keep retrying it.
 */
export async function razorpayWebhook(req, res) {
  if (!webhookSignatureValid(req.rawBody, req.get('x-razorpay-signature'))) {
    throw new AppError(400, 'BAD_SIGNATURE', 'Signature check failed.');
  }
  const event = req.body ?? {};
  const link = event.payload?.payment_link?.entity ?? {};
  const pay = event.payload?.payment?.entity ?? {};
  if (
    event.event === 'payment_link.expired' ||
    event.event === 'payment_link.cancelled' ||
    event.event === 'payment.failed'
  ) {
    const result = await paymentStore.recordRazorpayFailed({
      linkId: link.id ?? null,
      orderId: pay.order_id ?? link.order_id ?? null,
      reason: pay.error_description ?? `Razorpay: ${event.event}`,
    });
    res.json({ ok: true, result });
    return;
  }
  // A payment link has an order too: its order.paid finds no payment and changes nothing.
  const order = event.event === 'order.paid' ? event.payload?.order?.entity : null;
  if (!order && event.event !== 'payment_link.paid') {
    res.json({ ok: true, ignored: event.event ?? 'unknown' });
    return;
  }
  const result = await paymentStore.recordRazorpayPaid({
    linkId: order?.id ?? link.id,
    razorpayPaymentId: pay.id,
    razorpayOrderId: pay.order_id ?? link.order_id ?? null,
    amountPaise: pay.amount ?? link.amount_paid,
  });
  if (result === 'mismatch') console.error(`Razorpay amount mismatch for ${order?.id ?? link.id}`);
  res.json({ ok: true, result });
}

/**
 * Razorpay redirects the browser here after a Payment Link is completed
 * (callback_url). Queries Razorpay directly via settleFromRazorpay so the
 * query string cannot be forged, then renders a simple confirmation page.
 */
export async function razorpayCallback(req, res) {
  await sendCallbackPage(req, res);
}

// The Academy app's PaymentReturnActivity (AndroidManifest.xml) opens on this address.
const ACADEMY_APP_URL = 'aosacademy://payment';

/**
 * The same page for a link made in the Academy app: it goes back to the app by
 * itself, with a button in case the browser waits for a tap. Only the Android
 * app knows the address, so any other device gets the plain page.
 */
export async function razorpayAppCallback(req, res) {
  const onAndroid = /android/i.test(req.get('user-agent') ?? '');
  await sendCallbackPage(req, res, onAndroid ? ACADEMY_APP_URL : null);
}

async function sendCallbackPage(req, res, appUrl = null) {
  const linkId =
    typeof req.query.razorpay_payment_link_id === 'string' ? req.query.razorpay_payment_link_id : '';
  let payment = linkId ? await paymentStore.findByRazorpayLinkId(linkId) : null;
  if (payment && (await settleFromRazorpay(payment))) {
    payment = await paymentStore.findByRazorpayLinkId(linkId);
  }
  const paid = payment?.status === 'paid';
  const title = paid ? 'Payment completed' : 'Payment status';
  const message = paid
    ? 'Your payment has been received and confirmed. You can close this window and return to Abacus Online.'
    : payment
      ? 'Your payment is still being confirmed. You can close this window and refresh Abacus Online.'
      : 'We could not match this payment link. You can close this window and check Abacus Online.';
  res.status(200).type('html').send(`<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${title} · Abacus Online</title>${appUrl ? `\n    <meta http-equiv="refresh" content="0;url=${appUrl}" />` : ''}
    <style>
      body { font-family: system-ui, -apple-system, sans-serif; background: #f8fafc; color: #0f172a; margin: 0; display: grid; place-items: center; min-height: 100vh; padding: 24px; }
      .card { background: #fff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 28px; max-width: 420px; width: 100%; text-align: center; box-shadow: 0 4px 16px rgba(15, 23, 42, 0.06); }
      h1 { font-size: 20px; margin: 0 0 10px; }
      p { font-size: 14px; line-height: 1.5; color: #475569; margin: 0; }
      a { display: block; margin-top: 20px; padding: 14px; border-radius: 8px; background: #1d4ed8; color: #fff; font-weight: 600; text-decoration: none; }
    </style>
  </head>
  <body>
    <main class="card">
      <h1>${title}</h1>
      <p>${message}</p>${appUrl ? `\n      <a href="${appUrl}">Back to the app</a>` : ''}
    </main>
  </body>
</html>`);
}
