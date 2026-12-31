// AOS26: "Academies using it" on the Packages page counts running plans only
// (D-70; review of 31 Dec 2026, card 28). Needs a real, migrated Postgres.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

import { skip, testWorld } from './helpers/world.js';

const DAY = 864e5;
let w;
let owner;

before(async () => {
  if (skip) return;
  w = await testWorld('inuse');
  owner = w.asOwner(await w.owner());
});
after(() => w?.close());

test('an academy whose plan ended does not count as using the package or the extra', { skip }, async () => {
  const pkg = (
    await owner.post('/packages', {
      name: `Pack ${w.stamp}`,
      pricePerMonthPaise: 100000,
      studentLimit: 50,
      creditsPerMonth: 50,
    })
  ).body.package;
  const addonId = Number(
    await w.insert('addons', { name: `Extra ${w.stamp}`, price_paise: 5000, extra_students: 10 }),
  );
  for (const ends of [Date.now() + 10 * DAY, Date.now() - 300 * DAY]) {
    const plan_ends_at = new Date(ends).toISOString();
    const academy_id = await w.academy({ plan_ends_at });
    const planId = await w.insert('subscriptions', {
      academy_id,
      package_id: pkg.id,
      months: 1,
      price_per_month_paise: 100000,
      total_paise: 100000,
      starts_at: new Date(ends - 30 * DAY).toISOString(),
      ends_at: plan_ends_at,
      status: 'active', // it stays so until the next plan starts
    });
    await w.query(`INSERT INTO subscription_addons VALUES ($1, $2, 5000)`, [planId, addonId]);
  }

  const { packages, addons } = (await owner.get('/packages')).body;
  assert.equal(packages.find((p) => p.id === pkg.id).academiesUsing, 1);
  assert.equal(addons.find((a) => a.id === addonId).academiesUsing, 1);

  const edited = await owner.put(`/packages/${pkg.id}`, {
    name: pkg.name,
    pricePerMonthPaise: 200000,
    studentLimit: 50,
    creditsPerMonth: 50,
  });
  assert.equal(edited.body.academiesKeepingOldPrice, 1);
});
