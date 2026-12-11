// AOS26: M05 Packages and add-ons (owner only; mounted on the owner group).
//
//   GET  /api/owner/packages      the 3 packages and every add-on, each with
//                                 how many academies use it now
//   PUT  /api/owner/packages/:id  edit a package. There are always exactly 3,
//                                 so there is no create and no delete (D-29).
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

import { Router } from 'express';
import { AppError } from '../lib/errors.js';
import { packageStore } from '../packages/packageStore.js';

export const packagesRouter = Router();

// ---- input checks; each error names the form field it is about ----------

function cleanName(value) {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new AppError(400, 'REQUIRED', 'Enter a name.', 'name');
  }
  const name = value.trim();
  if (name.length > 40) throw new AppError(400, 'TOO_LONG', 'Use 40 characters or fewer.', 'name');
  return name;
}

function wholeNumber(value, field, label, min = 0) {
  if (!Number.isInteger(value) || value < min || value > 1_000_000_000) {
    throw new AppError(400, 'INVALID_NUMBER', `${label} must be a whole number of ${min} or more.`, field);
  }
  return value;
}

function cleanId(value) {
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1) throw new AppError(404, 'NOT_FOUND', 'No such item.');
  return n;
}

function packageInput(body = {}) {
  return {
    name: cleanName(body.name),
    pricePerMonthPaise: wholeNumber(body.pricePerMonthPaise, 'pricePerMonthPaise', 'Price'),
    studentLimit: wholeNumber(body.studentLimit, 'studentLimit', 'Students', 1),
    creditsPerMonth: wholeNumber(body.creditsPerMonth, 'creditsPerMonth', 'Assessment credits', 1),
  };
}

function addonInput(body = {}) {
  const input = {
    name: cleanName(body.name),
    pricePaise: wholeNumber(body.pricePaise, 'pricePaise', 'Price'),
    extraStudents: wholeNumber(body.extraStudents ?? 0, 'extraStudents', 'Extra students'),
    extraCredits: wholeNumber(body.extraCredits ?? 0, 'extraCredits', 'Extra credits'),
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
    studentLimit: row.student_limit,
    creditsPerMonth: row.credits_per_month,
    academiesUsing: Number(row.academies_using ?? 0),
    updatedAt: row.updated_at,
  };
}

function addonOut(row) {
  return {
    id: Number(row.id),
    name: row.name,
    pricePaise: row.price_paise,
    extraStudents: row.extra_students,
    extraCredits: row.extra_credits,
    isOffered: row.is_offered,
    academiesUsing: Number(row.academies_using ?? 0),
    updatedAt: row.updated_at,
  };
}

// ---- routes --------------------------------------------------------------

packagesRouter.get('/packages', async (req, res) => {
  const [packages, addons] = await Promise.all([packageStore.listPackages(), packageStore.listAddons()]);
  res.json({ packages: packages.map(packageOut), addons: addons.map(addonOut) });
});

packagesRouter.put('/packages/:id', async (req, res) => {
  const id = cleanId(req.params.id);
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
});

packagesRouter.post('/addons', async (req, res) => {
  const addon = await packageStore.createAddon(addonInput(req.body));
  res.status(201).json({ addon: addonOut(addon) });
});

packagesRouter.put('/addons/:id', async (req, res) => {
  const id = cleanId(req.params.id);
  const addon = await packageStore.updateAddon(id, addonInput(req.body));
  if (!addon) throw new AppError(404, 'NOT_FOUND', 'No such add-on.');
  res.json({ addon: addonOut(addon) });
});
