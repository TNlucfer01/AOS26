// AOS26: the Quote (glossary). One place that answers "what does this plan
// purchase cost, and what does it give?" for the four plan purchases:
//
//   first plan       price x months + 18% GST; the owner may type another
//                    total (e.g. a discount), and GST is split out of it
//   renewal          price x months + 18% GST, fixed (a discount goes
//                    through Change limits instead)
//   package change   the price difference for the days left (per day of a
//                    30-day month), whole rupees, never below 0, + 18% GST
//   add-on           add-on price + 18% GST; a total typed when it is
//                    recorded by hand on the Payments page is kept
//
// Everything here is pure: no database, no clock. The callers read the
// package, add-on and days left, and pass them in, so these rules can be
// tested without HTTP or a database. The competition fee is priced by the
// competition module, not here.

import { AppError } from '../utils/httpError.js';
import { gstFromBase, splitGstFromTotal } from '../utils/gst.js';
import { PLAN_MONTHS } from '../utils/paymentInput.js';

export const PURCHASES = ['first_plan', 'renew', 'change_package', 'addon'];

/** { baseAmountPaise, gstPaise, amountPaise } for a base amount before GST. */
function withGstSplit(baseAmountPaise) {
  const gstPaise = gstFromBase(baseAmountPaise);
  return { baseAmountPaise, gstPaise, amountPaise: baseAmountPaise + gstPaise };
}

/** The same three numbers for a total that already includes GST. */
function fromTypedTotal(amountPaise) {
  return { ...splitGstFromTotal(amountPaise), amountPaise };
}

/**
 * A package an academy can be put on: it exists, isn't retired, and has
 * its price and limits set. Throws the error the owner sees otherwise.
 */
export function assertUsablePackage(pkg, field = 'packageId') {
  if (!pkg) throw new AppError(400, 'REQUIRED', 'Choose a package.', field);
  if (pkg.retired_at)
    throw new AppError(400, 'RETIRED', `${pkg.name} is retired. Choose another package.`, field);
  if (pkg.price_per_month_paise === null || !pkg.student_limit || !pkg.credits_per_month) {
    throw new AppError(
      400,
      'PACKAGE_NOT_SET',
      `Set the price and limits of ${pkg.name} on the Packages page first.`,
      field,
    );
  }
  return pkg;
}

/** True when the package can be picked (the same rule, without throwing). */
export function isUsablePackage(pkg) {
  return Boolean(
    pkg &&
    !pkg.retired_at &&
    pkg.price_per_month_paise !== null &&
    pkg.student_limit &&
    pkg.credits_per_month,
  );
}

function assertMonths(months) {
  if (!PLAN_MONTHS.includes(months)) {
    throw new AppError(400, 'INVALID', 'Choose 1, 3, 6 or 12 months.', 'months');
  }
}

/** What a plan of `months` on `pkg` gives: the package's limits and credits. */
function planGives(pkg, months) {
  return {
    packageId: Number(pkg.id),
    packageName: pkg.name,
    months,
    studentLimit: pkg.student_limit,
    credits: pkg.credits_per_month * months,
  };
}

/**
 * First plan (Add academy, or the first payment later). typedTotalPaise is
 * the total the owner typed; without it, the list price is quoted.
 */
export function quoteFirstPlan({ pkg, months, typedTotalPaise }) {
  assertUsablePackage(pkg);
  assertMonths(months);
  const listPrice = withGstSplit(pkg.price_per_month_paise * months);
  const price = typedTotalPaise === undefined ? listPrice : fromTypedTotal(typedTotalPaise);
  return {
    purchase: 'first_plan',
    ...price,
    listAmountPaise: listPrice.amountPaise,
    ...planGives(pkg, months),
  };
}

/** Renewal: a new plan on `pkg` for `months`, at the list price. */
export function quoteRenew({ pkg, months }) {
  assertUsablePackage(pkg);
  assertMonths(months);
  return {
    purchase: 'renew',
    ...withGstSplit(pkg.price_per_month_paise * months),
    ...planGives(pkg, months),
  };
}

/**
 * Package change straight away: what it costs and gives for the days left.
 * A smaller package costs nothing (no refunds in version 1). studentsUsed
 * says whether the academy's students fit the new package. It doesn't check
 * that toPackage is usable: a waiting payment is settled even if the
 * package was retired since (the caller checks it before opening one).
 */
export function quoteChange({ fromPackage, toPackage, days, studentsUsed = 0 }) {
  const priceDiff = (toPackage.price_per_month_paise - fromPackage.price_per_month_paise) * (days / 30);
  // Round the base to whole rupees, never below zero; then add 18% GST.
  const baseAmountPaise = Math.max(0, Math.round(priceDiff / 100) * 100);
  const credits = Math.round((toPackage.credits_per_month - fromPackage.credits_per_month) * (days / 30));
  return {
    purchase: 'change_package',
    ...withGstSplit(baseAmountPaise),
    credits,
    days,
    isUpgrade: toPackage.price_per_month_paise >= fromPackage.price_per_month_paise,
    studentLimit: toPackage.student_limit,
    studentsFit: Number(studentsUsed) <= toPackage.student_limit,
  };
}

/**
 * Add-on: its list price + 18% GST, or a total typed when it is recorded
 * by hand on the Payments page.
 */
export function quoteAddon({ addon, typedTotalPaise }) {
  if (!addon || !addon.is_offered) throw new AppError(400, 'REQUIRED', 'Choose an add-on.', 'addonId');
  const listPrice = withGstSplit(addon.price_paise);
  const price = typedTotalPaise === undefined ? listPrice : fromTypedTotal(typedTotalPaise);
  return {
    purchase: 'addon',
    ...price,
    listAmountPaise: listPrice.amountPaise,
    addonId: Number(addon.id),
    addonName: addon.name,
    credits: addon.extra_credits ?? 0,
    extraStudents: addon.extra_students ?? 0,
  };
}

/**
 * When a plan bought now would end: now + months + the days still left, the
 * same sum startPlan() makes in SQL (months first, then days). A month that
 * has no such day ends on its last day, as Postgres does (31 Jan + 1 month
 * = 28 Feb).
 */
export function planEndsAfter(now, months, daysLeft = 0) {
  const start = new Date(now);
  const day = start.getUTCDate();
  const end = new Date(start);
  end.setUTCDate(1);
  end.setUTCMonth(end.getUTCMonth() + months);
  const lastDay = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth() + 1, 0)).getUTCDate();
  end.setUTCDate(Math.min(day, lastDay));
  end.setUTCDate(end.getUTCDate() + daysLeft);
  return end;
}
