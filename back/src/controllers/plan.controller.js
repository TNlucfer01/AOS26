// AOS26: plans and payments after the first payment (M04 academy page,
// M06 Payments page). Owner only, except the Razorpay webhook.
//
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
//   POST /api/owner/payments/:id/razorpay-link     a Razorpay link for a waiting payment
//   POST /api/public/razorpay/webhook              Razorpay says a link was paid
//
// Both ways of paying stay possible (12 Dec): marked paid by hand, or paid
// online through Razorpay. Each payment shows which.

import { AppError } from '../utils/httpError.js';
import { gstFromBase, splitGstFromTotal } from '../utils/gst.js';
import { idParam, isoDate, optionalText, requiredText, wholeNumber } from '../utils/validate.js';
import { sendCsv } from '../utils/csv.js';
import { academyStore } from '../models/academy.model.js';
import { packageStore } from '../models/package.model.js';
import { changeQuote, planStore } from '../models/plan.model.js';
import { CREDIT_REASONS, creditHistoryStore } from '../models/creditHistory.model.js';
import { razorpay, razorpayReady, webhookSignatureValid } from '../services/razorpay.service.js';
import { PLAN_MONTHS } from './academy.controller.js';

export const PAID_BY = ['cash', 'upi', 'bank_transfer', 'cheque', 'other'];
const PAGE_SIZE = 25;

function todayInIndia() {
  return new Date(Date.now() + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

/** How a payment marked by hand came in. */
export function paidInput(b = {}) {
  const paidOn = isoDate(b.paidOn, 'paidOn', { label: 'Paid on' });
  if (paidOn > todayInIndia()) {
    throw new AppError(400, 'INVALID_DATE', "The date paid can't be in the future.", 'paidOn');
  }
  if (!PAID_BY.includes(b.paidBy)) throw new AppError(400, 'REQUIRED', 'Choose how it was paid.', 'paidBy');
  return {
    paidOn,
    paidBy: b.paidBy,
    reference: optionalText(b.reference, 'reference', { max: 100 }),
    note: optionalText(b.note, 'note', { max: 300 }),
    proofImage: proofImageInput(b.proofImage),
  };
}

// The proof picture is optional. It must be a JPEG/PNG data URL under ~2 MB.
function proofImageInput(v) {
  if (v === undefined || v === null || v === '') return null;
  if (typeof v !== 'string' || !/^data:image\/(jpeg|png);base64,/.test(v) || v.length > 2_000_000) {
    throw new AppError(400, 'INVALID_IMAGE', 'The proof picture must be a JPG or PNG under 1.5 MB.', 'proofImage');
  }
  return v;
}

async function academyOr404(id) {
  const academy = await academyStore.findById(id);
  if (!academy) throw new AppError(404, 'NOT_FOUND', 'No such academy.');
  return academy;
}

/** A package an academy can move to: priced, with limits, not retired. */
async function usablePackage(packageId, field = 'packageId') {
  const pkg = Number.isInteger(packageId) ? await packageStore.findPackage(packageId) : undefined;
  if (!pkg) throw new AppError(400, 'REQUIRED', 'Choose a package.', field);
  if (pkg.retired_at)
    throw new AppError(400, 'RETIRED', `${pkg.name} is retired. Choose another package.`, field);
  if (pkg.price_per_month_paise === null || !pkg.student_limit || !pkg.credits_per_month) {
    throw new AppError(400, 'PACKAGE_NOT_SET', `Set the price and limits of ${pkg.name} first.`, field);
  }
  return pkg;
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
function describe(row) {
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

// ---- renew, change package, add-ons ----------------------------------------

export async function renew(req, res) {
  const id = idParam(req.params.id, 'academy');
  const academy = await academyOr404(id);
  if (academy.status === 'pending_payment') {
    throw new AppError(409, 'NOT_STARTED', 'This academy has no plan yet. Mark its first payment as paid.');
  }
  const b = req.body ?? {};
  const pkg = await usablePackage(b.packageId);
  if (!PLAN_MONTHS.includes(b.months))
    throw new AppError(400, 'INVALID', 'Choose 1, 3, 6 or 12 months.', 'months');
  const paid = b.markPaid ? paidInput(b.markPaid) : null;
  // The amount is (package price x months) + 18% GST; the owner can't type
  // another one here (Figma D-22). A discount can be given with Change limits.
  const baseAmountPaise = pkg.price_per_month_paise * b.months;
  const gstPaise = gstFromBase(baseAmountPaise);
  const paymentId = await planStore.createPayment({
    academyId: id,
    purpose: 'renew',
    packageId: pkg.id,
    months: b.months,
    baseAmountPaise,
    gstPaise,
    amountPaise: baseAmountPaise + gstPaise,
    ownerId: req.user.id,
    paid,
  });
  res.status(201).json({ payment: paymentOut(await planStore.findPayment(paymentId)) });
}

/** What changing package now would cost and give (shown in D-23 before saving). */
export async function quoteChange(req, res) {
  const id = idParam(req.params.id, 'academy');
  const academy = await academyOr404(id);
  const to = await usablePackage(Number(req.query.packageId));
  const from = await planStore.currentPackage(id);
  if (!from) throw new AppError(409, 'NOT_STARTED', 'This academy has no plan yet.');
  const days = await planStore.daysLeft(id);
  const quote = changeQuote({ fromPackage: from, toPackage: to, days });
  res.json({
    from: { id: Number(from.id), name: from.name, studentLimit: from.student_limit },
    to: {
      id: Number(to.id),
      name: to.name,
      studentLimit: to.student_limit,
      creditsPerMonth: to.credits_per_month,
    },
    daysLeft: days,
    baseAmountPaise: quote.baseAmountPaise,
    gstPaise: quote.gstPaise,
    amountPaise: quote.amountPaise,
    creditsChange: quote.credits,
    studentsFit: Number(academy.students_used) <= to.student_limit,
    planEndsAt: academy.plan_ends_at,
  });
}

export async function changePackage(req, res) {
  const id = idParam(req.params.id, 'academy');
  const academy = await academyOr404(id);
  const b = req.body ?? {};
  const to = await usablePackage(b.packageId);
  const from = await planStore.currentPackage(id);
  if (!from) throw new AppError(409, 'NOT_STARTED', 'This academy has no plan yet.');
  if (Number(from.id) === to.id)
    throw new AppError(400, 'SAME', `${academy.name} is already on ${to.name}.`, 'packageId');

  if (b.when === 'next_renewal') {
    if (Number(academy.students_used) > to.student_limit) {
      throw new AppError(
        409,
        'STUDENTS_DONT_FIT',
        `${academy.name} has ${academy.students_used} students and ${to.name} allows ${to.student_limit}.`,
        'packageId',
      );
    }
    await planStore.setNextPackage(id, to.id);
    res.json({ academy: { nextPackageId: to.id, nextPackageName: to.name }, payment: null });
    return;
  }
  if (b.when !== 'now') throw new AppError(400, 'INVALID', 'Choose when the change happens.', 'when');
  if (academy.status !== 'active') {
    throw new AppError(409, 'NOT_ACTIVE', 'The plan has ended. Renew on the new package instead.', 'when');
  }
  // A smaller package works only if the students already fit (Figma D-23).
  if (Number(academy.students_used) > to.student_limit) {
    throw new AppError(
      409,
      'STUDENTS_DONT_FIT',
      `${academy.name} has ${academy.students_used} students and ${to.name} allows ${to.student_limit}. Pick "At next renewal" instead.`,
      'packageId',
    );
  }
  const days = await planStore.daysLeft(id);
  const quote = changeQuote({ fromPackage: from, toPackage: to, days });
  const isUp = to.price_per_month_paise >= from.price_per_month_paise;
  // Nothing to pay (a smaller package): it happens at once, with no refund.
  const paid =
    quote.amountPaise === 0
      ? { paidOn: todayInIndia(), paidBy: null, reference: null, note: 'Nothing to pay.' }
      : b.markPaid
        ? paidInput(b.markPaid)
        : null;
  const paymentId = await planStore.createPayment({
    academyId: id,
    purpose: isUp ? 'upgrade' : 'downgrade',
    packageId: to.id,
    baseAmountPaise: quote.baseAmountPaise,
    gstPaise: quote.gstPaise,
    amountPaise: quote.amountPaise,
    creditsDelta: quote.credits,
    ownerId: req.user.id,
    paid,
  });
  res.status(201).json({ payment: paymentOut(await planStore.findPayment(paymentId)) });
}

export async function buyAddon(req, res) {
  const id = idParam(req.params.id, 'academy');
  const academy = await academyOr404(id);
  if (academy.status !== 'active') {
    throw new AppError(409, 'NOT_ACTIVE', 'Add-ons need a running plan. Renew the plan first.');
  }
  const b = req.body ?? {};
  const addon = Number.isInteger(b.addonId) ? await packageStore.findAddon(b.addonId) : undefined;
  if (!addon || !addon.is_offered) throw new AppError(400, 'REQUIRED', 'Choose an add-on.', 'addonId');
  const paid = b.markPaid ? paidInput(b.markPaid) : null;
  let baseAmountPaise;
  let gstPaise;
  let amountPaise;
  if (b.markPaid && b.markPaid.amountPaise !== undefined) {
    amountPaise = wholeNumber(b.markPaid.amountPaise, 'amountPaise', { label: 'Amount' });
    ({ baseAmountPaise, gstPaise } = splitGstFromTotal(amountPaise));
  } else {
    baseAmountPaise = addon.price_paise;
    gstPaise = gstFromBase(baseAmountPaise);
    amountPaise = baseAmountPaise + gstPaise;
  }
  const paymentId = await planStore.createPayment({
    academyId: id,
    purpose: 'addon',
    addonId: addon.id,
    baseAmountPaise,
    gstPaise,
    amountPaise,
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
  };
}

export async function listPayments(req, res) {
  const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
  const filters = paymentFilters(req.query);
  const [result, last30] = await Promise.all([
    planStore.listPayments({ ...filters, limit: PAGE_SIZE, offset: (page - 1) * PAGE_SIZE }),
    planStore.moneyReceived(30),
  ]);
  res.json({
    payments: result.rows.map(paymentOut),
    total: result.total,
    page,
    pageSize: PAGE_SIZE,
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
  const points = await planStore.revenue({ ...r, academyId });
  res.json({
    ...r,
    points,
    totalPaise: points.reduce((sum, p) => sum + p.paise, 0),
    count: points.reduce((sum, p) => sum + p.count, 0),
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
  const detail = await planStore.findPaymentDetail(idParam(req.params.id, 'payment'));
  if (!detail) throw new AppError(404, 'NOT_FOUND', 'No such payment.');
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
  try {
    await razorpay.cancelLink(payment.razorpay_link_id);
  } catch (err) {
    throw new AppError(
      409,
      'LINK_NOT_CANCELLED',
      `The Razorpay link couldn't be cancelled, so it may have been paid already. Check Razorpay, then refresh. (${err.message})`,
    );
  }
  await planStore.clearRazorpayLink(payment.id);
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
  await planStore.markPaid(paymentId, { ...paid, ownerId: req.user.id });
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
    req.body = { addonId: b.addonId, markPaid: { ...b, amountPaise: b.amountPaise } };
    await buyAddon(req, res);
    return;
  }
  throw new AppError(400, 'REQUIRED', 'Choose what it pays for.', 'for');
}

export async function makeRazorpayLink(req, res) {
  const paymentId = idParam(req.params.id, 'payment');
  const payment = await planStore.findPayment(paymentId);
  if (!payment) throw new AppError(404, 'NOT_FOUND', 'No such payment.');
  if (payment.status !== 'pending')
    throw new AppError(409, 'NOT_PENDING', 'This payment is no longer waiting.');
  if (payment.razorpay_link_url) {
    res.json({ payment: paymentOut(payment) }); // one link per payment
    return;
  }
  if (payment.amount_paise < 100) throw new AppError(400, 'TOO_SMALL', 'Razorpay needs at least ₹1.');
  const academy = await academyOr404(Number(payment.academy_id));
  const link = await razorpay.createLink({
    paymentId,
    amountPaise: payment.amount_paise,
    description: `${academy.name}: ${describe(payment)}`,
    academy: { name: academy.name, email: academy.email, phone: academy.phone },
  });
  await planStore.saveRazorpayLink(paymentId, link);
  res.json({ payment: paymentOut(await planStore.findPayment(paymentId)) });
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
  if (event.event === 'payment_link.expired' || event.event === 'payment_link.cancelled' || event.event === 'payment.failed') {
    const result = await planStore.recordRazorpayFailed({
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
  const result = await planStore.recordRazorpayPaid({
    linkId: link.id,
    razorpayPaymentId: pay.id,
    razorpayOrderId: pay.order_id ?? link.order_id ?? null,
    amountPaise: pay.amount ?? link.amount_paid,
  });
  if (result === 'mismatch') console.error(`Razorpay amount mismatch for link ${link.id}`);
  res.json({ ok: true, result });
}

// ---- limits -----------------------------------------------------------------

const REASON_WORDS = {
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
  if (academy.status === 'pending_payment') {
    throw new AppError(409, 'NOT_STARTED', 'This academy has no plan yet. Mark its first payment as paid.');
  }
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
