// AOS26: buying after the first plan (M04 academy page). Owner only.
//
//   GET  /api/owner/quote                          the Quote for any plan purchase
//   POST /api/owner/academies/:id/renew            D-22 renew plan
//   POST /api/owner/academies/:id/change-package   D-23 change package
//   POST /api/owner/academies/:id/addons           buy an add-on (e.g. +500 credits)
//
// Every price comes from the Quote (services/plan.quote.js), and whether it
// may be bought from the Plan purchase (services/plan.purchase.js). These
// functions only read what those need and open the payment.

import { AppError } from '../utils/httpError.js';
import { idParam } from '../utils/validate.js';
import { paidInput } from '../utils/paymentInput.js';
import { packageStore } from '../models/package.model.js';
import { planStore } from '../models/plan.model.js';
import { paymentOut } from '../services/payment.view.js';
import { sellAddon } from '../services/plan.sale.js';
import { assertCan } from '../services/academy.standing.js';
import {
  PURCHASES,
  assertUsablePackage,
  planEndsAfter,
  quoteAddon,
  quoteChange,
  quoteFirstPlan,
  quoteRenew,
} from '../services/plan.quote.js';
import {
  assertFitsAtRenewal,
  assertOtherPackage,
  assertStarted,
  changePurchase,
  movesPackage,
  renewPurchase,
} from '../services/plan.purchase.js';
import { academyOr404 } from './academyOr404.js';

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
  const from = assertStarted(await planStore.currentPackage(academy.id));
  const days = await planStore.daysLeft(academy.id);
  return quoteChange({ fromPackage: from, toPackage, days, studentsUsed: academy.students_used });
}

/**
 * The Quote as the website gets it (amounts in paise). For a purchase that
 * starts a plan, endsAt is when that plan would end if it started now, and
 * daysLeft the days of the old plan that are in it. Both empty otherwise.
 */
function quoteOut(q, { daysLeft = null } = {}) {
  return {
    purchase: q.purchase,
    baseAmountPaise: q.baseAmountPaise,
    gstPaise: q.gstPaise,
    amountPaise: q.amountPaise,
    credits: q.credits,
    months: q.months ?? null,
    days: q.days ?? null,
    daysLeft,
    endsAt: daysLeft === null ? null : planEndsAfter(new Date(), q.months, daysLeft).toISOString(),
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
    const quote = quoteFirstPlan({ pkg: await packageFor(q.packageId), months });
    res.json({ quote: quoteOut(quote, { daysLeft: 0 }) });
    return;
  }
  const academy = await academyOr404(idParam(q.academyId, 'academy'));
  if (q.purchase === 'renew') {
    const pkg = await packageFor(q.packageId);
    const quote = quoteRenew({ pkg, months });
    const studentsFit =
      !movesPackage(academy, pkg) || Number(academy.students_used ?? 0) <= pkg.student_limit;
    res.json({
      quote: quoteOut({ ...quote, studentsFit }, { daysLeft: await planStore.daysLeft(academy.id) }),
    });
    return;
  }
  if (q.purchase === 'addon') {
    res.json({ quote: quoteOut(quoteAddon({ addon: await addonFor(q.addonId) })) });
    return;
  }
  res.json({ quote: quoteOut(await changeQuoteFor(academy, await packageFor(q.packageId))) });
}

export async function renew(req, res) {
  const id = idParam(req.params.id, 'academy');
  const academy = await academyOr404(id);
  assertCan(academy, 'renew');
  const b = req.body ?? {};
  const pkg = await packageFor(b.packageId);
  // A fixed price: the owner can't type another one here (Figma D-22).
  // A discount can be given with Change limits.
  const purchase = renewPurchase({
    academyId: id,
    academy,
    pkg,
    months: b.months,
    expectedAmountPaise: b.expectedAmountPaise,
  });
  const paid = b.markPaid ? paidInput(b.markPaid) : null;
  const paymentId = await planStore.createPayment({ ...purchase, ownerId: req.user.id, paid });
  res.status(201).json({ payment: paymentOut(await planStore.findPayment(paymentId)) });
}

export async function changePackage(req, res) {
  const id = idParam(req.params.id, 'academy');
  const academy = await academyOr404(id);
  const b = req.body ?? {};
  const to = assertUsablePackage(await packageFor(b.packageId));
  const from = await planStore.currentPackage(id);
  assertOtherPackage({ academy, from, to });

  if (b.when === 'next_renewal') {
    assertFitsAtRenewal({ academy, to });
    await planStore.setNextPackage(id, to.id);
    res.json({ academy: { nextPackageId: to.id, nextPackageName: to.name }, payment: null });
    return;
  }
  if (b.when !== 'now') throw new AppError(400, 'INVALID', 'Choose when the change happens.', 'when');
  assertCan(academy, 'changePackageNow', { field: 'when' });
  const purchase = changePurchase({
    academyId: id,
    academy,
    from,
    to,
    days: await planStore.daysLeft(id),
    expectedAmountPaise: b.expectedAmountPaise,
  });
  const paid = purchase.paid ?? (b.markPaid ? paidInput(b.markPaid) : null);
  const paymentId = await planStore.createPayment({ ...purchase, ownerId: req.user.id, paid });
  res.status(201).json({ payment: paymentOut(await planStore.findPayment(paymentId)) });
}

export async function buyAddon(req, res) {
  const b = req.body ?? {};
  const payment = await sellAddon({
    academy: await academyOr404(idParam(req.params.id, 'academy')),
    addonId: b.addonId,
    expectedAmountPaise: b.expectedAmountPaise,
    markPaid: b.markPaid,
    ownerId: req.user.id,
  });
  res.status(201).json({ payment: paymentOut(payment) });
}
