// AOS26: plans and payments after the first payment (M04 academy page,
// M06 Payments page). Owner only, except the Razorpay webhook.
//
//   GET  /api/owner/quote                          the Quote for any plan purchase
//   POST /api/owner/academies/:id/renew            D-22 renew plan
//   POST /api/owner/academies/:id/change-package   D-23 change package
//   POST /api/owner/academies/:id/addons           buy an add-on (e.g. +500 credits)
//   GET  /api/owner/academies/:id/payments         Payments tab
//   GET  /api/owner/academies/:id/limits           Limits and usage tab (?reason=&from=&to=)
//   POST /api/owner/academies/:id/limits           D-1 change limits (with a reason)
//   POST /api/owner/academies/:id/limits/:changeId/undo   D-35 undo a change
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
import { idParam, isoDate, requiredText, wholeNumber } from '../utils/validate.js';
import { sendCsv } from '../utils/csv.js';
import { sortParam, pageSizeParam } from '../utils/sort.js';
import { academyStore } from '../models/academy.model.js';
import { packageStore } from '../models/package.model.js';
import { planStore } from '../models/plan.model.js';
import { CREDIT_REASONS, creditHistoryStore } from '../models/creditHistory.model.js';
import { razorpayReady, webhookSignatureValid } from '../services/razorpay.service.js';
import { paidInput, todayInIndia } from '../utils/paymentInput.js';
import { CANCELLED_BY_OWNER, paymentStore } from '../models/payment.model.js';
import {
  cancelLinkOrRefuse,
  emailOut,
  emailPaymentLink,
  makePaymentLink,
  settleFromRazorpay,
} from '../services/paymentLink.service.js';
import { assertCan } from '../services/academy.standing.js';
import {
  PURCHASES,
  assertUsablePackage,
  quoteAddon,
  quoteChange,
  quoteFirstPlan,
  quoteRenew,
} from '../services/plan.quote.js';

export { PAID_BY, paidInput } from '../utils/paymentInput.js';

const PAGE_SIZE = 25;

async function academyOr404(id) {
  const academy = await academyStore.findById(id);
  if (!academy) throw new AppError(404, 'NOT_FOUND', 'No such academy.');
  return academy;
}

const PURPOSE_WORDS = {
  new: 'New',
  renew: 'Renew',
  upgrade: 'Change package',
  downgrade: 'Change package',
  addon: 'Add-on',
  competition_fee: 'Competition fee',
};

/** "Renew · Standard", "Add-on · +500 credits", ... as on the Figma tables. */
export function describe(row) {
  const what = row.addon_name ?? row.competition_name ?? row.package_name;
  return what ? `${PURPOSE_WORDS[row.purpose]} · ${what}` : PURPOSE_WORDS[row.purpose];
}

export function paymentOut(row) {
  return {
    id: Number(row.id),
    academyId: Number(row.academy_id),
    academyName: row.academy_name,
    purpose: row.purpose,
    description: describe(row),
    packageName: row.package_name ?? null,
    months: row.months ?? null,
    addonName: row.addon_name ?? null,
    baseAmountPaise: row.base_amount_paise ?? null,
    gstPaise: row.gst_paise ?? null,
    amountPaise: row.amount_paise,
    status: row.status, // pending | paid | failed
    cancelled: row.status === 'failed' && Boolean(row.note?.startsWith(CANCELLED_BY_OWNER)),
    method: row.method, // manual | razorpay
    paidBy: row.paid_by ?? null,
    reference: row.reference,
    note: row.note,
    razorpayPaymentId: row.razorpay_payment_id,
    razorpayLinkUrl: row.razorpay_link_url ?? null,
    paidAt: row.paid_at,
    createdAt: row.created_at,
  };
}

// ---- quotes, renew, change package, add-ons --------------------------------
//
// Every price comes from the Quote (services/plan.quote.js). These
// functions only read what the Quote needs and open the payment.

async function packageFor(packageId) {
  const id = Number(packageId);
  return Number.isInteger(id) ? packageStore.findPackage(id) : undefined;
}

async function addonFor(addonId) {
  const id = Number(addonId);
  return Number.isInteger(id) ? packageStore.findAddon(id) : undefined;
}

/** The Quote for a package change now, read from the academy's current plan. */
async function changeQuoteFor(academy, toPackage) {
  assertUsablePackage(toPackage);
  const from = await planStore.currentPackage(academy.id);
  if (!from) throw new AppError(409, 'NOT_STARTED', 'This academy has no plan yet.');
  const days = await planStore.daysLeft(academy.id);
  return {
    from,
    quote: quoteChange({ fromPackage: from, toPackage, days, studentsUsed: academy.students_used }),
  };
}

/** The Quote as the website gets it (amounts in paise). */
function quoteOut(q) {
  return {
    purchase: q.purchase,
    baseAmountPaise: q.baseAmountPaise,
    gstPaise: q.gstPaise,
    amountPaise: q.amountPaise,
    credits: q.credits,
    months: q.months ?? null,
    days: q.days ?? null,
    studentLimit: q.studentLimit ?? null,
    extraStudents: q.extraStudents ?? null,
    studentsFit: q.studentsFit ?? null,
  };
}

/**
 * GET /api/owner/quote?purchase=first_plan|renew|change_package|addon
 *   &academyId=&packageId=&months=&addonId=
 * What a plan purchase would cost and give now, before it is saved.
 */
export async function getQuote(req, res) {
  const q = req.query;
  if (!PURCHASES.includes(q.purchase)) {
    throw new AppError(400, 'INVALID', 'Choose what is being bought.', 'purchase');
  }
  const months = q.months === undefined ? undefined : Number(q.months);
  if (q.purchase === 'first_plan') {
    res.json({ quote: quoteOut(quoteFirstPlan({ pkg: await packageFor(q.packageId), months })) });
    return;
  }
  const academy = await academyOr404(idParam(q.academyId, 'academy'));
  if (q.purchase === 'renew') {
    res.json({ quote: quoteOut(quoteRenew({ pkg: await packageFor(q.packageId), months })) });
    return;
  }
  if (q.purchase === 'addon') {
    res.json({ quote: quoteOut(quoteAddon({ addon: await addonFor(q.addonId) })) });
    return;
  }
  const { quote } = await changeQuoteFor(academy, await packageFor(q.packageId));
  res.json({ quote: quoteOut(quote) });
}

export async function renew(req, res) {
  const id = idParam(req.params.id, 'academy');
  const academy = await academyOr404(id);
  assertCan(academy, 'renew');
  const b = req.body ?? {};
  const pkg = await packageFor(b.packageId);
  // A fixed price: the owner can't type another one here (Figma D-22).
  // A discount can be given with Change limits.
  const quote = quoteRenew({ pkg, months: b.months });
  assertSamePrice(quote, b.expectedAmountPaise);
  const paid = b.markPaid ? paidInput(b.markPaid) : null;
  const paymentId = await planStore.createPayment({
    academyId: id,
    purpose: 'renew',
    packageId: pkg.id,
    months: quote.months,
    baseAmountPaise: quote.baseAmountPaise,
    gstPaise: quote.gstPaise,
    amountPaise: quote.amountPaise,
    ownerId: req.user.id,
    paid,
  });
  res.status(201).json({ payment: paymentOut(await planStore.findPayment(paymentId)) });
}

/** What changing package now would cost and give (shown in D-23 before saving). */
export async function quoteChangePackage(req, res) {
  const id = idParam(req.params.id, 'academy');
  const academy = await academyOr404(id);
  const to = await packageFor(req.query.packageId);
  const { from, quote } = await changeQuoteFor(academy, to);
  res.json({
    from: { id: Number(from.id), name: from.name, studentLimit: from.student_limit },
    to: {
      id: Number(to.id),
      name: to.name,
      studentLimit: to.student_limit,
      creditsPerMonth: to.credits_per_month,
    },
    daysLeft: quote.days,
    baseAmountPaise: quote.baseAmountPaise,
    gstPaise: quote.gstPaise,
    amountPaise: quote.amountPaise,
    creditsChange: quote.credits,
    studentsFit: quote.studentsFit,
    planEndsAt: academy.plan_ends_at,
  });
}

/**
 * A fixed-price purchase must be saved at the price the owner saw: the
 * website sends the total it showed, and a different Quote now is refused.
 */
function assertSamePrice(quote, expected) {
  const shown = wholeNumber(expected, 'expectedAmountPaise', { label: 'Amount shown' });
  if (shown !== quote.amountPaise) {
    throw new AppError(409, 'PRICE_CHANGED', 'The price changed, check it again.', 'expectedAmountPaise');
  }
}

const NEXT_RENEWAL_HINT = ' Pick "At next renewal" instead.';

function studentsDontFit(academy, to, extra = '', used = academy.students_used) {
  return new AppError(
    409,
    'STUDENTS_DONT_FIT',
    `${academy.name} has ${used} students and ${to.name} allows ${to.student_limit}.${extra}`,
    'packageId',
  );
}

export async function changePackage(req, res) {
  const id = idParam(req.params.id, 'academy');
  const academy = await academyOr404(id);
  const b = req.body ?? {};
  const to = assertUsablePackage(await packageFor(b.packageId));
  const from = await planStore.currentPackage(id);
  if (!from) throw new AppError(409, 'NOT_STARTED', 'This academy has no plan yet.');
  if (Number(from.id) === Number(to.id))
    throw new AppError(400, 'SAME', `${academy.name} is already on ${to.name}.`, 'packageId');

  if (b.when === 'next_renewal') {
    if (Number(academy.students_used) > to.student_limit) throw studentsDontFit(academy, to);
    await planStore.setNextPackage(id, to.id);
    res.json({ academy: { nextPackageId: to.id, nextPackageName: to.name }, payment: null });
    return;
  }
  if (b.when !== 'now') throw new AppError(400, 'INVALID', 'Choose when the change happens.', 'when');
  assertCan(academy, 'changePackageNow', { field: 'when' });
  const { quote } = await changeQuoteFor(academy, to);
  // A smaller package works only if the students already fit (Figma D-23).
  if (!quote.studentsFit) throw studentsDontFit(academy, to, NEXT_RENEWAL_HINT);
  assertSamePrice(quote, b.expectedAmountPaise);
  // Nothing to pay (a smaller package): it happens at once, with no refund.
  const paid =
    quote.amountPaise === 0
      ? { paidOn: todayInIndia(), paidBy: null, reference: null, note: 'Nothing to pay.' }
      : b.markPaid
        ? paidInput(b.markPaid)
        : null;
  const paymentId = await planStore.createPayment({
    academyId: id,
    purpose: quote.isUpgrade ? 'upgrade' : 'downgrade',
    packageId: to.id,
    baseAmountPaise: quote.baseAmountPaise,
    gstPaise: quote.gstPaise,
    amountPaise: quote.amountPaise,
    creditsDelta: quote.credits,
    ownerId: req.user.id,
    paid,
    // Checked again with the academy locked, so a student added meanwhile counts.
    mustFit: { pkg: to, fail: (used) => studentsDontFit(academy, to, NEXT_RENEWAL_HINT, used) },
  });
  res.status(201).json({ payment: paymentOut(await planStore.findPayment(paymentId)) });
}

export async function buyAddon(req, res) {
  const id = idParam(req.params.id, 'academy');
  const academy = await academyOr404(id);
  assertCan(academy, 'buyAddon');
  const b = req.body ?? {};
  const addon = Number.isInteger(b.addonId) ? await packageStore.findAddon(b.addonId) : undefined;
  quoteAddon({ addon }); // the add-on is checked first
  const paid = b.markPaid ? paidInput(b.markPaid) : null;
  // A total typed when it is recorded by hand on the Payments page is kept.
  const typedTotalPaise =
    b.markPaid && b.markPaid.amountPaise !== undefined
      ? wholeNumber(b.markPaid.amountPaise, 'amountPaise', { label: 'Amount' })
      : undefined;
  const quote = quoteAddon({ addon, typedTotalPaise });
  if (typedTotalPaise === undefined) assertSamePrice(quote, b.expectedAmountPaise);
  const paymentId = await planStore.createPayment({
    academyId: id,
    purpose: 'addon',
    addonId: addon.id,
    baseAmountPaise: quote.baseAmountPaise,
    gstPaise: quote.gstPaise,
    amountPaise: quote.amountPaise,
    ownerId: req.user.id,
    paid,
  });
  res.status(201).json({ payment: paymentOut(await planStore.findPayment(paymentId)) });
}

// ---- payments ---------------------------------------------------------------

function paymentFilters(q) {
  return {
    search: typeof q.search === 'string' ? q.search.trim().slice(0, 80) : '',
    academyId: q.academyId ? idParam(q.academyId, 'academy') : undefined,
    method: ['manual', 'razorpay'].includes(q.method) ? q.method : undefined,
    status: ['pending', 'paid', 'failed'].includes(q.status) ? q.status : undefined,
    purpose: ['packages', 'addons', 'competition_fee'].includes(q.purpose) ? q.purpose : undefined,
    sort: sortParam(q),
  };
}

export async function listPayments(req, res) {
  const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
  const pageSize = pageSizeParam(req.query, PAGE_SIZE);
  const filters = paymentFilters(req.query);
  const [result, last30] = await Promise.all([
    planStore.listPayments({ ...filters, limit: pageSize, offset: (page - 1) * pageSize }),
    planStore.moneyReceived(30),
  ]);
  res.json({
    payments: result.rows.map(paymentOut),
    total: result.total,
    page,
    pageSize,
    receivedLast30DaysPaise: last30,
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
  res.json({
    ...r,
    points,
    totalPaise: points.reduce((sum, p) => sum + p.paise, 0),
    count: points.reduce((sum, p) => sum + p.count, 0),
    packagesPaise,
    addonsPaise,
  });
}

export async function exportPayments(req, res) {
  const { rows } = await planStore.listPayments(paymentFilters(req.query));
  sendCsv(
    res,
    'aos26-payments.csv',
    [
      ['Date', (r) => (r.paid_at ?? r.created_at)?.toISOString?.().slice(0, 10) ?? ''],
      ['Academy', (r) => r.academy_name],
      ['Purpose', (r) => describe(r)],
      ['Base (Rs)', (r) => (r.base_amount_paise != null ? (r.base_amount_paise / 100).toFixed(2) : '')],
      ['GST 18% (Rs)', (r) => (r.gst_paise != null ? (r.gst_paise / 100).toFixed(2) : '')],
      ['Amount (Rs)', (r) => (r.amount_paise / 100).toFixed(2)],
      ['Method', (r) => r.method],
      ['Paid by', (r) => r.paid_by],
      ['Status', (r) => r.status],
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

/**
 * The receipt number of a paid payment: MT-R- and the payment's id, padded
 * to 6 digits (MT-R-000042). The id never changes and is never reused, so
 * the same payment always prints the same number. Waiting or failed
 * payments have no receipt.
 */
export function receiptNumber(payment) {
  if (payment.status !== 'paid') return null;
  return `MT-R-${String(payment.id).padStart(6, '0')}`;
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
  await cancelLinkOrRefuse(payment.razorpay_link_id);
  await paymentStore.clearRazorpayLink(payment.id);
}

export async function markPaid(req, res) {
  const paymentId = idParam(req.params.id, 'payment');
  const payment = await planStore.findPayment(paymentId);
  if (!payment) throw new AppError(404, 'NOT_FOUND', 'No such payment.');
  if (payment.status !== 'pending') {
    throw new AppError(409, 'NOT_PENDING', 'This payment is no longer waiting. Refresh to see it.');
  }
  const paid = paidInput(req.body);
  await cancelLinkFirst(payment);
  await paymentStore.markPaid(paymentId, { ...paid, ownerId: req.user.id });
  res.json({ payment: paymentOut(await planStore.findPayment(paymentId)) });
}

/**
 * D-25 Record a payment by hand from the Payments page. It is either for
 * a waiting payment (paymentId) or a new add-on (addonId).
 */
export async function recordPayment(req, res) {
  const b = req.body ?? {};
  const academyId = Number.isInteger(b.academyId) ? b.academyId : null;
  if (!academyId) throw new AppError(400, 'REQUIRED', 'Choose an academy.', 'academyId');
  await academyOr404(academyId);
  if (Number.isInteger(b.paymentId)) {
    const payment = await planStore.findPayment(b.paymentId);
    if (!payment || Number(payment.academy_id) !== academyId || payment.status !== 'pending') {
      throw new AppError(400, 'REQUIRED', 'Choose what it pays for.', 'for');
    }
    req.params.id = String(b.paymentId);
    await markPaid(req, res);
    return;
  }
  if (Number.isInteger(b.addonId)) {
    req.params.id = String(academyId);
    req.body = {
      addonId: b.addonId,
      expectedAmountPaise: b.expectedAmountPaise,
      markPaid: { ...b, amountPaise: b.amountPaise },
    };
    await buyAddon(req, res);
    return;
  }
  throw new AppError(400, 'REQUIRED', 'Choose what it pays for.', 'for');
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
  if (payment.amount_paise < 100) throw new AppError(400, 'TOO_SMALL', 'Razorpay needs at least ₹1.');
  const academy = await academyOr404(Number(payment.academy_id));
  const what = describe(payment);
  const link = await makePaymentLink(payment, academy, what);
  const email = await emailPaymentLink(academy, payment, { url: link.url, what });
  res.json({ payment: paymentOut(await planStore.findPayment(payment.id)), email: emailOut(email) });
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
    what: describe(payment),
  });
  res.json({ payment: paymentOut(payment), email: emailOut(email) });
}

/**
 * "Cancel payment" on a waiting payment. Its Razorpay link is cancelled
 * first, so it can't be paid online after this; if Razorpay refuses, nothing
 * changes. Competition fees keep their own rules (registrations close).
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
  await cancelLinkOrRefuse(payment.razorpay_link_id);
  if (!(await paymentStore.cancelByOwner(payment.id))) {
    throw new AppError(409, 'NOT_PENDING', 'This payment was paid a moment ago. Refresh to see it.');
  }
  res.json({ payment: paymentOut(await planStore.findPayment(payment.id)) });
}

/**
 * Razorpay calls this when a payment link is paid. No login: it is trusted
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
  if (event.event !== 'payment_link.paid') {
    res.json({ ok: true, ignored: event.event ?? 'unknown' });
    return;
  }
  const result = await paymentStore.recordRazorpayPaid({
    linkId: link.id,
    razorpayPaymentId: pay.id,
    razorpayOrderId: pay.order_id ?? link.order_id ?? null,
    amountPaise: pay.amount ?? link.amount_paid,
  });
  if (result === 'mismatch') console.error(`Razorpay amount mismatch for link ${link.id}`);
  res.json({ ok: true, result });
}

/**
 * Razorpay redirects the browser here after a Payment Link is completed
 * (callback_url). Queries Razorpay directly via settleFromRazorpay so the
 * query string cannot be forged, then renders a simple confirmation page.
 */
export async function razorpayCallback(req, res) {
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
    <title>${title} · Abacus Online</title>
    <style>
      body { font-family: system-ui, -apple-system, sans-serif; background: #f8fafc; color: #0f172a; margin: 0; display: grid; place-items: center; min-height: 100vh; padding: 24px; }
      .card { background: #fff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 28px; max-width: 420px; width: 100%; text-align: center; box-shadow: 0 4px 16px rgba(15, 23, 42, 0.06); }
      h1 { font-size: 20px; margin: 0 0 10px; }
      p { font-size: 14px; line-height: 1.5; color: #475569; margin: 0; }
    </style>
  </head>
  <body>
    <main class="card">
      <h1>${title}</h1>
      <p>${message}</p>
    </main>
  </body>
</html>`);
}

// ---- limits -----------------------------------------------------------------

export const REASON_WORDS = {
  plan_grant: 'Plan started',
  plan_ended: 'Plan ended',
  top_up: 'Top-up add-on',
  owner_change: 'Changed by owner',
  assessment: 'Assessment',
};

/**
 * ?reason=&from=&to= on the credit history table (Figma D-35 filters).
 * A reason outside the list, a bad date or from after to is refused.
 */
export function creditFilters(q = {}) {
  const f = {};
  if (q.reason) {
    if (!CREDIT_REASONS.includes(q.reason)) {
      throw new AppError(400, 'INVALID', 'Choose a reason from the list.', 'reason');
    }
    f.reason = q.reason;
  }
  if (q.from) f.from = isoDate(q.from, 'from', { label: 'From' });
  if (q.to) f.to = isoDate(q.to, 'to', { label: 'To' });
  if (f.from && f.to && f.from > f.to) {
    throw new AppError(400, 'INVALID_DATE', "'From' must be on or before 'To'.", 'from');
  }
  return f;
}

export async function getLimits(req, res) {
  const id = idParam(req.params.id, 'academy');
  await academyOr404(id);
  const filters = creditFilters(req.query);
  const [history, overrides] = await Promise.all([
    creditHistoryStore.listForAcademy(id, filters),
    planStore.listOverrides(id),
  ]);
  // Which changes can still be undone: the latest change of each field,
  // not an undo itself, not undone yet.
  const latestByField = {};
  for (const o of overrides) latestByField[o.field] ??= Number(o.id);
  const undoable = new Set(
    overrides
      .filter((o) => !o.undone_at && !o.undoes_override_id && latestByField[o.field] === Number(o.id))
      .map((o) => Number(o.id)),
  );
  res.json({
    creditHistory: history.map((h) => ({
      id: Number(h.id),
      change: h.change,
      reason: h.reason,
      reasonText:
        h.reason === 'assessment' && h.assessment_name
          ? `Assessment: ${h.assessment_name}`
          : REASON_WORDS[h.reason],
      note: h.note,
      balanceAfter: h.balance_after,
      createdAt: h.created_at,
      changeId: h.limit_override_id ? Number(h.limit_override_id) : null,
      canUndo: h.limit_override_id ? undoable.has(Number(h.limit_override_id)) : false,
    })),
    changes: overrides.map((o) => ({
      id: Number(o.id),
      field: o.field,
      oldValue: o.old_value,
      newValue: o.new_value,
      reason: o.reason,
      createdAt: o.created_at,
      undoneAt: o.undone_at,
      isUndo: Boolean(o.undoes_override_id),
      canUndo: undoable.has(Number(o.id)),
    })),
  });
}

export async function changeLimits(req, res) {
  const id = idParam(req.params.id, 'academy');
  const academy = await academyOr404(id);
  assertCan(academy, 'changeLimits');
  const b = req.body ?? {};
  const change = {
    reason: requiredText(b.reason, 'reason', { label: 'Reason', max: 300 }),
    ownerId: req.user.id,
  };
  if (b.studentLimit !== undefined) {
    change.studentLimit = wholeNumber(b.studentLimit, 'studentLimit', { label: 'Students' });
    if (change.studentLimit < Number(academy.students_used)) {
      throw new AppError(
        409,
        'STUDENTS_DONT_FIT',
        `${academy.name} already has ${academy.students_used} active students.`,
        'studentLimit',
      );
    }
  }
  if (b.creditsLeft !== undefined)
    change.creditsLeft = wholeNumber(b.creditsLeft, 'creditsLeft', { label: 'Credits left' });
  if (b.planEndsOn !== undefined)
    change.planEndsAt = isoDate(b.planEndsOn, 'planEndsOn', { label: 'End date' });
  const changed = await planStore.changeLimits(id, change);
  if (!changed.length) throw new AppError(400, 'NOTHING_CHANGED', 'Nothing was changed.', 'studentLimit');
  res.json({ changed });
}

export async function undoLimitChange(req, res) {
  const id = idParam(req.params.id, 'academy');
  await academyOr404(id);
  await planStore.undoOverride(id, idParam(req.params.changeId, 'change'), req.user.id);
  res.json({ ok: true });
}
