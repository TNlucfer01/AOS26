// AOS26: M05 Packages and add-ons (owner only; mounted on the owner group).
//
//   GET  /api/owner/packages      the 3 packages and every add-on, each with
//                                 how many academies use it now
//   POST /api/owner/packages      new package (12 Dec audit: the owner can add one)
//   PUT  /api/owner/packages/:id  edit a package
//   POST /api/owner/packages/:id/retire    stop offering it (never deleted,
//   POST /api/owner/packages/:id/unretire  because old plans point at it)
//   POST /api/owner/addons        new add-on, e.g. a credit top-up
//   PUT  /api/owner/addons/:id    edit an add-on, or hide it. Add-ons are
//                                 never deleted once they exist (D-34).
//
// Money is in paise everywhere in the API (₹1 = 100 paise), so there are no
// rounding errors. The website turns it into rupees for display.
//
// Assessment credits: a package gives credits per month. An academy on a
// plan of N months gets N times that, all at the start, as one pool that
// every assessment draws from (1 credit per student who takes it).

import { AppError } from '../utils/httpError.js';
import { gstFromBase, withGst } from '../utils/gst.js';
import { idParam, requiredText, wholeNumber } from '../utils/validate.js';
import { packageStore } from '../models/package.model.js';
import { isUsablePackage } from '../services/plan.quote.js';

// ---- input checks (each error names the form field it is about) --------

const cleanName = (value) => requiredText(value, 'name', { label: 'Name', max: 40 });

function packageInput(body = {}) {
  return {
    name: cleanName(body.name),
    pricePerMonthPaise: wholeNumber(body.pricePerMonthPaise, 'pricePerMonthPaise', { label: 'Price' }),
    studentLimit: wholeNumber(body.studentLimit, 'studentLimit', { label: 'Students', min: 1 }),
    creditsPerMonth: wholeNumber(body.creditsPerMonth, 'creditsPerMonth', {
      label: 'Assessment credits',
      min: 1,
    }),
  };
}

function addonInput(body = {}) {
  const input = {
    name: cleanName(body.name),
    pricePaise: wholeNumber(body.pricePaise, 'pricePaise', { label: 'Price' }),
    extraStudents: wholeNumber(body.extraStudents ?? 0, 'extraStudents', { label: 'Extra students' }),
    extraCredits: wholeNumber(body.extraCredits ?? 0, 'extraCredits', { label: 'Extra credits' }),
    isOffered: body.isOffered !== false, // offered unless told otherwise
  };
  if (input.extraStudents === 0 && input.extraCredits === 0) {
    throw new AppError(
      400,
      'EMPTY_ADDON',
      'An add-on must give extra credits or extra students.',
      'extraCredits',
    );
  }
  return input;
}

// ---- database rows -> what the website gets -----------------------------

function packageOut(row) {
  return {
    id: Number(row.id),
    sortOrder: row.sort_order,
    name: row.name,
    pricePerMonthPaise: row.price_per_month_paise,
    // The website shows these as they are and does no GST maths (#54, D-76).
    priceWithGstPerMonthPaise:
      row.price_per_month_paise === null || row.price_per_month_paise === undefined
        ? null
        : withGst(row.price_per_month_paise),
    gstPerMonthPaise:
      row.price_per_month_paise === null || row.price_per_month_paise === undefined
        ? null
        : gstFromBase(row.price_per_month_paise),
    studentLimit: row.student_limit,
    creditsPerMonth: row.credits_per_month,
    academiesUsing: Number(row.academies_using ?? 0),
    retiredAt: row.retired_at ?? null,
    // Can it be sold now? The website lists only these in its plan dialogs.
    usable: isUsablePackage(row),
    updatedAt: row.updated_at,
  };
}

function addonOut(row) {
  return {
    id: Number(row.id),
    name: row.name,
    pricePaise: row.price_paise,
    priceWithGstPaise: withGst(row.price_paise),
    gstPaise: gstFromBase(row.price_paise),
    extraStudents: row.extra_students,
    extraCredits: row.extra_credits,
    isOffered: row.is_offered,
    academiesUsing: Number(row.academies_using ?? 0),
    updatedAt: row.updated_at,
  };
}

// ---- routes --------------------------------------------------------------

export async function listPackages(req, res) {
  const [packages, addons] = await Promise.all([packageStore.listPackages(), packageStore.listAddons()]);
  res.json({ packages: packages.map(packageOut), addons: addons.map(addonOut) });
}

export async function updatePackage(req, res) {
  const id = idParam(req.params.id, 'package');
  const input = packageInput(req.body);

  const before = await packageStore.findPackage(id);
  if (!before) throw new AppError(404, 'NOT_FOUND', 'No such package.');
  const oldPrice = before.price_per_month_paise;
  const usingNow = Number(before.academies_using ?? 0);
  const after = await packageStore.updatePackage(id, input);

  // Academies already on this package keep the price they paid until they
  // renew, because each plan stores its own copy of the price (D-27).
  // Tell the website how many, so it can say so.
  const priceChanged = oldPrice !== null && oldPrice !== input.pricePerMonthPaise;
  res.json({
    package: packageOut(after),
    academiesKeepingOldPrice: priceChanged ? usingNow : 0,
  });
}

export async function createPackage(req, res) {
  const pkg = await packageStore.createPackage(packageInput(req.body));
  res.status(201).json({ package: packageOut(pkg) });
}

async function setRetired(req, res, retired) {
  const id = idParam(req.params.id, 'package');
  if (retired) {
    const others = (await packageStore.listPackages()).filter((p) => !p.retired_at && Number(p.id) !== id);
    if (!others.length) {
      throw new AppError(409, 'LAST_PACKAGE', "You can't retire the last package. Add another one first.");
    }
  }
  const pkg = await packageStore.setRetired(id, retired);
  if (!pkg) throw new AppError(404, 'NOT_FOUND', 'No such package.');
  res.json({ package: packageOut(pkg) });
}

export const retirePackage = (req, res) => setRetired(req, res, true);
export const unretirePackage = (req, res) => setRetired(req, res, false);

export async function createAddon(req, res) {
  const addon = await packageStore.createAddon(addonInput(req.body));
  res.status(201).json({ addon: addonOut(addon) });
}

export async function updateAddon(req, res) {
  const id = idParam(req.params.id, 'add-on');
  const addon = await packageStore.updateAddon(id, addonInput(req.body));
  if (!addon) throw new AppError(404, 'NOT_FOUND', 'No such add-on.');
  res.json({ addon: addonOut(addon) });
}

// Delete for good. Only works while nothing uses it; once an academy has
// bought it, the owner retires (package) or hides (add-on) it instead.
async function deleteOne(req, res, kind) {
  const isPackage = kind === 'package';
  const id = idParam(req.params.id, kind);
  try {
    const found = isPackage ? await packageStore.deletePackage(id) : await packageStore.deleteAddon(id);
    if (!found) throw new AppError(404, 'NOT_FOUND', `No such ${kind}.`);
  } catch (err) {
    if (err.code !== 'IN_USE') throw err;
    throw new AppError(
      409,
      'IN_USE',
      isPackage
        ? 'Academies have used this package, so it can’t be deleted. Retire it instead.'
        : 'Academies have bought this add-on, so it can’t be deleted. Hide it instead.',
    );
  }
  res.status(204).end();
}

export const deletePackage = (req, res) => deleteOne(req, res, 'package');
export const deleteAddon = (req, res) => deleteOne(req, res, 'add-on');
