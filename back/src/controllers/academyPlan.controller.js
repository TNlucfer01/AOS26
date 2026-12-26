// AOS26: Academy app Plan and payments (app tickets #22 to #24).
//
//   GET  /api/academy/plan    the package, end date, students used and limit,
//                             credits with their history, and the payments (#22)
//   GET  /api/academy/plan/renew   the Quote for 1, 3, 6 and 12 months (#23)
//   POST /api/academy/plan/renew   open the renewal and its payment link (#23)
//   GET  /api/academy/plan/packages        packages with the Quote to change now (#24)
//   POST /api/academy/plan/change-package  change package now (#24)
//   GET  /api/academy/plan/addons          add-ons on offer with their price (#24)
//   POST /api/academy/plan/addons          buy an add-on through its payment link (#24)
//
// Every read is the signed-in academy's own (academyOf). Prices come from
// the Quote (services/plan.quote.js), the same as on the owner website.

import { AppError } from '../utils/httpError.js';
import { academyOf } from '../middlewares/auth.js';
import { academyHomeStore } from '../models/academyHome.model.js';
import { academyStore } from '../models/academy.model.js';
import { creditHistoryStore } from '../models/creditHistory.model.js';
import { packageStore } from '../models/package.model.js';
import { paymentStore } from '../models/payment.model.js';
import { planStore } from '../models/plan.model.js';
import { homeSummary } from '../services/academy.home.js';
import { assertCan } from '../services/academy.standing.js';
import {
  isUsablePackage,
  planEndsAfter,
  quoteAddon,
  quoteChange,
  quoteRenew,
} from '../services/plan.quote.js';
import {
  addonPurchase,
  assertStarted,
  changePurchase,
  overLimitWarning,
  renewPurchase,
} from '../services/plan.purchase.js';
import { isOrder, razorpayReady } from '../services/razorpay.service.js';
import { openWithPaymentLink, payLinkOut } from '../services/paymentLink.service.js';
import { PLAN_MONTHS } from '../utils/paymentInput.js';
import { creditReasonWords, paymentWords } from '../services/words.js';

const PAYMENT_ROWS = 100; // the newest ones
const PAYMENT_STATUS_WORDS = { pending: 'Waiting for payment', paid: 'Paid', failed: 'Not paid' };

const iso = (v) => (v ? new Date(v).toISOString() : null);

/** A payment as the academy sees it: what it was for, how much, and where it stands. */
export function academyPaymentRow(row) {
  return {
    id: Number(row.id),
    purpose: row.purpose,
    description: paymentWords(row),
    amountPaise: Number(row.amount_paise),
    status: row.status, // pending | paid | failed
    statusWords: PAYMENT_STATUS_WORDS[row.status] ?? row.status,
    createdAt: iso(row.created_at),
    paidAt: iso(row.paid_at),
  };
}

export function creditRow(h) {
  return {
    id: Number(h.id),
    change: Number(h.change),
    reasonText: creditReasonWords(h),
    // The test a row can open: null for other changes and for a deleted test.
    assessmentId: h.assessment_id && h.assessment_name ? Number(h.assessment_id) : null,
    balanceAfter: Number(h.balance_after),
    createdAt: iso(h.created_at),
  };
}

export async function getPlan(req, res) {
  const academyId = academyOf(req);
  const [row, pkg, history, { rows: payments }] = await Promise.all([
    academyHomeStore.summaryRow(academyId),
    planStore.currentPackage(academyId),
    creditHistoryStore.listForAcademy(academyId),
    planStore.listPayments({ academyId, limit: PAYMENT_ROWS }),
  ]);
  if (!row) throw new AppError(401, 'SESSION_EXPIRED', 'Your session has ended. Please log in again.');
  const summary = homeSummary(row);
  res.json({
    plan: {
      packageId: pkg ? Number(pkg.id) : null,
      packageName: pkg?.name ?? null,
      standing: summary.standing,
      planEndsAt: summary.planEndsAt,
      daysLeft: summary.daysLeft,
      studentsUsed: summary.studentsUsed,
      studentLimit: summary.studentLimit,
      creditsTotal: summary.creditsTotal,
      creditsUsed: Number(row.credits_used ?? 0),
      creditsHeld: Number(row.credits_held ?? 0),
      creditsLeft: summary.creditsLeft,
      planWarning: summary.planWarning,
      expiredMessage: summary.expiredMessage,
    },
    creditHistory: history.map(creditRow),
    payments: payments.map(academyPaymentRow),
  });
}

// ---- renew (#23) --------------------------------------------------------------

async function academyOrSessionEnded(academyId) {
  const academy = await academyStore.findById(academyId);
  if (!academy) throw new AppError(401, 'SESSION_EXPIRED', 'Your session has ended. Please log in again.');
  return academy;
}

/**
 * The package a renewal is on: the one Markitech set for the next renewal,
 * if any, otherwise the package the academy is on now.
 */
async function renewalPackage(academy) {
  const id = academy.next_package_id ?? academy.package_id;
  const pkg = id ? await packageStore.findPackage(Number(id)) : undefined;
  if (!pkg) throw new AppError(409, 'NOT_STARTED', "You don't have a plan to renew yet. Contact Markitech.");
  if (!isUsablePackage(pkg)) {
    throw new AppError(
      409,
      'PACKAGE_NOT_OFFERED',
      `${pkg.name} is no longer offered. Contact Markitech to choose another.`,
    );
  }
  return pkg;
}

/** Credits left to spend now (held credits are already promised to running assessments). */
async function creditsLeftNow(academyId) {
  const row = await academyHomeStore.summaryRow(academyId);
  return row ? homeSummary(row) : null;
}

/** "Your 340 credits left will end", when renewing early leaves credits behind. */
export function creditsEndWarning(summary) {
  if (!summary || summary.standing !== 'active' || summary.creditsLeft <= 0) return null;
  const n = summary.creditsLeft;
  return `Your ${n} ${n === 1 ? 'credit' : 'credits'} left will end when the new plan starts.`;
}

/**
 * One renewal choice. startsAt and endsAt say when the new plan would run if
 * paid now: it starts at once and the days left carry over (startPlan).
 */
function renewOption(quote, { now, daysLeft }) {
  return {
    months: quote.months,
    baseAmountPaise: quote.baseAmountPaise,
    gstPaise: quote.gstPaise,
    amountPaise: quote.amountPaise,
    credits: quote.credits,
    studentLimit: quote.studentLimit,
    startsAt: now.toISOString(),
    endsAt: planEndsAfter(now, quote.months, daysLeft).toISOString(),
  };
}

export async function renewQuote(req, res) {
  const academyId = academyOf(req);
  const academy = await academyOrSessionEnded(academyId);
  const pkg = await renewalPackage(academy);
  const summary = await creditsLeftNow(academyId);
  const daysLeft = summary?.daysLeft ?? 0;
  const now = new Date();
  res.json({
    packageId: Number(pkg.id),
    packageName: pkg.name,
    options: PLAN_MONTHS.map((months) => renewOption(quoteRenew({ pkg, months }), { now, daysLeft })),
    daysLeft,
    creditsLeft: summary?.creditsLeft ?? 0,
    creditsWarning: creditsEndWarning(summary),
  });
}

// shortcut: one server process only (Render runs one); with more, take turns in the database.
const openingFor = new Map(); // academy id -> the payment it is opening now

/**
 * Opens one payment at a time for each academy, so pressing Pay twice at once
 * finds the first payment with its link, not one still being made.
 */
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

/** What the app opens to pay, then the Waiting / Paid screen follows the payment. */
async function openPayLink(academy, p, inApp) {
  const { payment, link } = await openWithPaymentLink({
    open: async () => planStore.findPayment(await planStore.createPayment(p)),
    academy,
    what: paymentWords,
    fromApp: true,
    inApp,
  });
  return payLinkOut({
    paymentId: payment.id,
    amountPaise: payment.amount_paise,
    link,
    academy,
    what: paymentWords(payment),
  });
}

/**
 * The same link or order again for a payment still waiting, or null when this
 * app can't open it: an older app doesn't know Razorpay's checkout.
 */
async function payLinkAgain(academy, waiting, inApp) {
  if (!waiting?.razorpay_link_url && !(inApp && isOrder(waiting?.razorpay_link_id))) return null;
  return payLinkOut({
    paymentId: waiting.id,
    amountPaise: waiting.amount_paise,
    link: { id: waiting.razorpay_link_id, url: waiting.razorpay_link_url },
    academy,
    what: paymentWords(await planStore.findPayment(waiting.id)),
  });
}

/**
 * Opens a plan payment. When one is already waiting, the same purchase gets
 * its link again (pressing Pay twice), and anything else is refused in words.
 */
async function openPlanPayment(academy, p, inApp, samePurchase) {
  try {
    return await openPayLink(academy, p, inApp);
  } catch (err) {
    if (!(err instanceof AppError) || err.code !== 'PENDING_EXISTS') throw err;
    const waiting = await paymentStore.waitingPlan(Number(academy.id));
    const again = waiting && samePurchase(waiting) && (await payLinkAgain(academy, waiting, inApp));
    if (again) return again;
    throw new AppError(
      409,
      'PENDING_EXISTS',
      'You already have a renewal or package change waiting for payment. Pay that one, or ask Markitech to cancel it.',
    );
  }
}

export async function renew(req, res) {
  const academyId = academyOf(req);
  const academy = await academyOrSessionEnded(academyId);
  assertCan(academy, 'renew'); // works with an ended plan too (D-26)
  const b = req.body ?? {};
  const pkg = await renewalPackage(academy);
  const purchase = renewPurchase({
    academyId,
    pkg,
    months: b.months,
    expectedAmountPaise: b.expectedAmountPaise,
  });
  if (!razorpayReady()) throw new AppError(503, 'RAZORPAY_NOT_SET_UP', 'Online payment is not set up.');
  const link = await inTurn(academyId, () =>
    openPlanPayment(
      academy,
      { ...purchase, ownerId: null },
      b.inApp === true,
      (w) =>
        w.purpose === 'renew' &&
        Number(w.months) === purchase.months &&
        Number(w.package_id) === Number(pkg.id) &&
        Number(w.amount_paise) === purchase.amountPaise,
    ),
  );
  res.status(201).json(link);
}

// ---- change package and add-ons (#24) ------------------------------------------

async function currentPackageOf(academyId) {
  return assertStarted(await planStore.currentPackage(academyId), 'academy');
}

function changeOption(pkg, from, days, used) {
  const quote = quoteChange({ fromPackage: from, toPackage: pkg, days, studentsUsed: used });
  return {
    id: Number(pkg.id),
    name: pkg.name,
    studentLimit: pkg.student_limit,
    creditsPerMonth: pkg.credits_per_month,
    pricePerMonthPaise: pkg.price_per_month_paise,
    current: Number(pkg.id) === Number(from.id),
    quote: {
      baseAmountPaise: quote.baseAmountPaise,
      gstPaise: quote.gstPaise,
      amountPaise: quote.amountPaise,
      creditsChange: quote.credits,
      studentsFit: quote.studentsFit,
    },
    overLimitWarning: overLimitWarning(used, pkg),
  };
}

export async function listChangePackages(req, res) {
  const academyId = academyOf(req);
  const academy = await academyOrSessionEnded(academyId);
  const from = await currentPackageOf(academyId);
  const days = await planStore.daysLeft(academyId);
  const used = Number(academy.students_used ?? 0);
  const packages = (await packageStore.listPackages()).filter(
    (p) => isUsablePackage(p) || Number(p.id) === Number(from.id),
  );
  res.json({
    planEndsAt: iso(academy.plan_ends_at),
    daysLeft: days,
    studentsUsed: used,
    packages: packages.map((p) => changeOption(p, from, days, used)),
  });
}

export async function changePackageNow(req, res) {
  const academyId = academyOf(req);
  const academy = await academyOrSessionEnded(academyId);
  assertCan(academy, 'changePackageNow', { audience: 'academy' });
  const b = req.body ?? {};
  const id = Number(b.packageId);
  const to = Number.isInteger(id) ? await packageStore.findPackage(id) : undefined;
  if (!to || !isUsablePackage(to)) throw new AppError(400, 'REQUIRED', 'Choose a package.', 'packageId');
  const from = await currentPackageOf(academyId);
  const purchase = changePurchase({
    academyId,
    academy,
    from,
    to,
    days: await planStore.daysLeft(academyId),
    expectedAmountPaise: b.expectedAmountPaise,
    audience: 'academy',
  });
  // Nothing to pay (a smaller package): it happens at once, with no refund.
  if (purchase.paid) {
    const paymentId = await planStore.createPayment({ ...purchase, ownerId: null });
    res.status(201).json({ paymentId: Number(paymentId), url: null, amountPaise: 0, applied: true });
    return;
  }
  if (!razorpayReady()) throw new AppError(503, 'RAZORPAY_NOT_SET_UP', 'Online payment is not set up.');
  const link = await inTurn(academyId, () =>
    openPlanPayment(
      academy,
      { ...purchase, ownerId: null },
      b.inApp === true,
      (w) =>
        ['upgrade', 'downgrade'].includes(w.purpose) &&
        Number(w.package_id) === Number(to.id) &&
        Number(w.amount_paise) === purchase.amountPaise,
    ),
  );
  res.status(201).json({ ...link, applied: false });
}

function addonOption(addon) {
  const quote = quoteAddon({ addon });
  return {
    id: Number(addon.id),
    name: addon.name,
    extraStudents: quote.extraStudents,
    extraCredits: quote.credits,
    baseAmountPaise: quote.baseAmountPaise,
    gstPaise: quote.gstPaise,
    amountPaise: quote.amountPaise,
  };
}

export async function listAddons(req, res) {
  const addons = (await packageStore.listAddons()).filter((a) => a.is_offered);
  res.json({ addons: addons.map(addonOption) });
}

export async function buyAddon(req, res) {
  const academyId = academyOf(req);
  const academy = await academyOrSessionEnded(academyId);
  assertCan(academy, 'buyAddon', { audience: 'academy' });
  const b = req.body ?? {};
  const id = Number(b.addonId);
  const addon = Number.isInteger(id) ? await packageStore.findAddon(id) : undefined;
  // Refuses an add-on that isn't on offer, or a price that changed.
  const purchase = addonPurchase({ academyId, addon, expectedAmountPaise: b.expectedAmountPaise });
  if (!razorpayReady()) throw new AppError(503, 'RAZORPAY_NOT_SET_UP', 'Online payment is not set up.');
  // Pressing Pay twice for the same add-on gets the same link.
  const link = await inTurn(academyId, async () => {
    const waiting = await paymentStore.waitingAddon(academyId, addon.id);
    const same = waiting && Number(waiting.amount_paise) === purchase.amountPaise;
    const again = same && (await payLinkAgain(academy, waiting, b.inApp === true));
    return again || openPayLink(academy, { ...purchase, ownerId: null }, b.inApp === true);
  });
  res.status(201).json(link);
}
