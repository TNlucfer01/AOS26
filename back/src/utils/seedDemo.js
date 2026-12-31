// AOS26: demo data for usability testing (issues #20 to #22).
//
//   npm run db:seed-demo              (only on a database with no academies or competitions)
//   npm run db:seed-demo -- --reset   (DELETES all academies, students, payments and competitions first)
//
// What it makes: 7 academies (one for each status the website shows), about
// 100 students, assessments with real copied questions and answers, credit
// history that adds up, a year of payments, message logs, and 4 competitions
// (draft, registration open, marked, results released). Dates are worked out
// from "now", so the demo always looks current.
//
// Why one big function: the rows depend on each other (a payment starts a
// subscription, which grants credits, which assessments then use). Building
// them in date order in one place keeps every total right.
//
// Kept: owners, the question bank, reminder settings and migrations.
// Needs: an owner (npm run db:seed) and the question bank (npm run db:seed-questions).
// The demo login password comes from DEMO_PASSWORD (default DemoPass123!).

import { pathToFileURL } from 'node:url';
import { writeSoldTerms } from '../models/payment.model.js';
import { hashPassword } from '../services/password.service.js';
import { gstFromBase, splitGstFromTotal } from './gst.js';
import { planTriggerDue, usageTriggerDue, reminderMessage } from '../services/reminder.service.js';
import { rankLevelAttempts } from '../services/competition.rules.js';
import { DEMO_LINK_PREFIX } from '../services/razorpay.service.js';

const DAY = 24 * 60 * 60 * 1000;
const IST_OFFSET = 5.5 * 60 * 60 * 1000;
export const DEMO_PASSWORD_DEFAULT = 'DemoPass123!';

// Tables the demo owns. Emptied together (child tables included), so no
// table outside this list may point at them. Owners, questions, packages,
// reminder_settings and schema_migrations are NOT in the list.
const DEMO_TABLES = [
  'certificates',
  'competition_answers',
  'competition_attempts',
  'competition_papers',
  'registrations',
  'competitions',
  'answers',
  'attempts',
  'assessment_questions',
  'assessment_students',
  'assessments',
  'promotions',
  'credit_history',
  'limit_overrides',
  'subscription_addons',
  'subscriptions',
  'inbox_entries',
  'device_tokens',
  'academy_phones',
  'notification_logs',
  'payments',
  'students',
  'student_groups',
  'academies',
  'addons',
];

export const DEMO_PACKAGES = [
  { sort: 1, name: 'Basic', pricePaise: 150000, students: 50, credits: 1000 },
  { sort: 2, name: 'Standard', pricePaise: 200000, students: 150, credits: 1500 },
  { sort: 3, name: 'Pro', pricePaise: 250000, students: 200, credits: 2000 },
];

// ---- small helpers -------------------------------------------------------

/** A tiny seeded random number maker (mulberry32): same seed, same demo every run. */
function makeRandom(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Insert many rows at once. rows = objects with the same keys.
 * Returns the new ids in the same order as the rows.
 */
async function insertRows(client, table, rows, returning = 'id') {
  if (!rows.length) return [];
  const cols = Object.keys(rows[0]);
  const perChunk = Math.floor(60000 / cols.length); // Postgres allows 65,535 values per query
  const ids = [];
  for (let start = 0; start < rows.length; start += perChunk) {
    const chunk = rows.slice(start, start + perChunk);
    const params = [];
    const values = chunk.map((row) => {
      const marks = cols.map((c) => {
        params.push(row[c]);
        return `$${params.length}`;
      });
      return `(${marks.join(', ')})`;
    });
    const sql = `INSERT INTO ${table} (${cols.join(', ')}) VALUES ${values.join(', ')}${
      returning ? ` RETURNING ${returning}` : ''
    }`;
    const res = await client.query(sql, params);
    if (returning) ids.push(...res.rows.map((r) => Number(r.id)));
  }
  return ids;
}

const FIRST = [
  'Aarav',
  'Asha',
  'Diya',
  'Ishaan',
  'Kavya',
  'Rohan',
  'Meera',
  'Arjun',
  'Nila',
  'Karthik',
  'Ananya',
  'Vikram',
  'Lakshmi',
  'Siddharth',
  'Pooja',
  'Harish',
  'Divya',
  'Naveen',
  'Sneha',
  'Rahul',
  'Keerthana',
  'Varun',
  'Swathi',
  'Pranav',
  'Janani',
  'Adithya',
  'Bhavana',
  'Gokul',
  'Haritha',
  'Madhav',
];
const LAST = [
  'Raman',
  'Iyer',
  'Kumar',
  'Nair',
  'Reddy',
  'Pillai',
  'Menon',
  'Rao',
  'Sharma',
  'Krishnan',
  'Das',
  'Shetty',
];
const FATHER = [
  'Suresh',
  'Ramesh',
  'Mahesh',
  'Ganesh',
  'Prakash',
  'Senthil',
  'Murali',
  'Vijay',
  'Anand',
  'Ravi',
];
const MOTHER = ['Lalitha', 'Revathi', 'Geetha', 'Usha', 'Kala', 'Priya', 'Saranya', 'Deepa', 'Vani', 'Radha'];

// ---- the main job --------------------------------------------------------

/**
 * Fill the database with the demo. client = a connection from getClient().
 * Runs in its own transaction: all of it or nothing.
 * Returns a short summary of what was made.
 */
export async function seedDemo(client, { reset = false, now = new Date(), password } = {}) {
  const demoPassword = password || process.env.DEMO_PASSWORD || DEMO_PASSWORD_DEFAULT;
  const rand = makeRandom(26);
  const pick = (list) => list[Math.floor(rand() * list.length)];
  const between = (lo, hi) => lo + Math.floor(rand() * (hi - lo + 1));
  const at = (days, minutes = 0) => new Date(now.getTime() + days * DAY + minutes * 60000);
  // A whole hour in India time, `days` from today (competition exams need whole hours).
  const istAt = (days, hour) => {
    const ist = new Date(now.getTime() + days * DAY + IST_OFFSET);
    return new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate(), hour) - IST_OFFSET);
  };

  await client.query('BEGIN');
  try {
    // 1. Safety checks.
    const owner = (await client.query(`SELECT id FROM owners ORDER BY created_at, id LIMIT 1`)).rows[0];
    if (!owner) throw new Error('No owner yet. Run npm run db:seed first.');
    const ownerId = owner.id; // a uuid

    const thin = (
      await client.query(
        `SELECT l AS level FROM generate_series(0, 8) l
          WHERE (SELECT count(*) FROM questions q WHERE q.level = l) < 100`,
      )
    ).rows;
    if (thin.length) {
      throw new Error(
        `The question bank needs at least 100 questions per level (short: level ${thin
          .map((r) => r.level)
          .join(', ')}). Run npm run db:seed-questions first.`,
      );
    }

    const existing = (
      await client.query(`SELECT (SELECT count(*) FROM academies) + (SELECT count(*) FROM competitions)
                + (SELECT count(*) FROM addons) AS n`)
    ).rows[0];
    if (Number(existing.n) > 0 && !reset) {
      throw new Error(
        'This database already has academies, competitions or add-ons. ' +
          'Run with --reset to delete them and load the demo instead.',
      );
    }

    // 2. Clear the old demo (or clutter). RESTART IDENTITY makes ids start at 1,
    //    so roll numbers start at AB10001.
    await client.query(`TRUNCATE ${DEMO_TABLES.join(', ')} RESTART IDENTITY`);

    // 3. Packages: exactly Basic, Standard and Pro, in use, with demo prices.
    await client.query(
      `DELETE FROM packages WHERE id NOT IN (
         SELECT DISTINCT ON (lower(name)) id FROM packages
          WHERE lower(name) IN ('basic', 'standard', 'pro') ORDER BY lower(name), id)`,
    );
    await client.query(`UPDATE packages SET sort_order = sort_order + 1000`); // frees 1, 2, 3
    const pkg = {};
    for (const p of DEMO_PACKAGES) {
      const found = await client.query(
        `UPDATE packages SET sort_order = $1, name = $2, price_per_month_paise = $3, student_limit = $4,
                credits_per_month = $5, retired_at = NULL, updated_at = now()
          WHERE lower(name) = lower($2) RETURNING id`,
        [p.sort, p.name, p.pricePaise, p.students, p.credits],
      );
      let id = found.rows[0]?.id;
      if (!id) {
        id = (
          await client.query(
            `INSERT INTO packages (sort_order, name, price_per_month_paise, student_limit, credits_per_month)
             VALUES ($1, $2, $3, $4, $5) RETURNING id`,
            [p.sort, p.name, p.pricePaise, p.students, p.credits],
          )
        ).rows[0].id;
      }
      pkg[p.name] = { ...p, id: Number(id) };
    }

    // 4. Add-ons: two on offer, one old one hidden.
    const [addonCredits, addonStudents] = await insertRows(client, 'addons', [
      {
        name: '+500 Assessment Credits',
        price_paise: 50000,
        extra_students: 0,
        extra_credits: 500,
        is_offered: true,
      },
      {
        name: '+25 Extra Students',
        price_paise: 40000,
        extra_students: 25,
        extra_credits: 0,
        is_offered: true,
      },
      {
        name: 'Old 100 credit pack',
        price_paise: 15000,
        extra_students: 0,
        extra_credits: 100,
        is_offered: false,
      },
    ]);

    // 5. The question bank, kept in memory to copy from.
    const bank = new Map(); // level -> [{ id, type, numbers, answer }]
    for (const q of (await client.query(`SELECT id, level, type, numbers, answer FROM questions ORDER BY id`))
      .rows) {
      if (!bank.has(q.level)) bank.set(q.level, []);
      bank.get(q.level).push(q);
    }
    /** n different questions from one level (add_sub only when addSubOnly). */
    function drawQuestions(level, n, addSubOnly = false) {
      const pool = bank.get(level).filter((q) => !addSubOnly || q.type === 'add_sub');
      if (pool.length < n) throw new Error(`Level ${level} needs at least ${n} questions in the bank.`);
      const out = new Set();
      while (out.size < n) out.add(pool[Math.floor(rand() * pool.length)]);
      return [...out];
    }
    /** Answers for a paper with exactly `score` right. */
    function markPaper(questions, score) {
      const right = new Set();
      while (right.size < score) right.add(Math.floor(rand() * questions.length));
      return questions.map((q, i) => ({
        q,
        correct: right.has(i),
        given: right.has(i) ? String(q.answer) : String(Number(q.answer) + between(1, 9)),
        ms: between(3000, 14000),
      }));
    }

    const passwordHash = await hashPassword(demoPassword);

    // 6. Academies. Each has a plan story; dates are days from now.
    const A = [
      {
        key: 'kids',
        name: 'Kids Math',
        owner: 'Kavitha Rajan',
        city: 'Coimbatore',
        status: 'active',
        students: 50,
      },
      {
        key: 'sri',
        name: 'Sri Abacus',
        owner: 'Srinivasan K',
        city: 'Chennai',
        status: 'active',
        students: 20,
      },
      {
        key: 'vedic',
        name: 'Vedic Minds Academy',
        owner: 'Anitha Menon',
        city: 'Kochi',
        status: 'expired',
        students: 6,
      },
      {
        key: 'bright',
        name: 'Bright Beads Centre',
        owner: 'Rakesh Shetty',
        city: 'Mangaluru',
        status: 'active',
        students: 8,
      },
      {
        key: 'little',
        name: 'Little Fingers Abacus',
        owner: 'Deepa Nair',
        city: 'Madurai',
        status: 'active',
        students: 8,
      },
      {
        key: 'genius',
        name: 'Genius Abacus Studio',
        owner: 'Harini Rao',
        city: 'Hyderabad',
        status: 'active',
        students: 6,
      },
      {
        key: 'sunrise',
        name: 'Sunrise Abacus',
        owner: 'Murugan P',
        city: 'Salem',
        status: 'pending_payment',
        students: 0,
      },
    ];
    const academyRows = A.map((a, i) => {
      const email = `${a.key}.academy@example.com`;
      const login = a.status !== 'pending_payment';
      return {
        name: a.name,
        description: `${a.name}, ${a.city}. Demo academy.`,
        owner_name: a.owner,
        phone: `9000000${String(i + 1).padStart(3, '0')}`,
        whatsapp: `9000000${String(i + 1).padStart(3, '0')}`,
        email,
        address: `${10 + i} Main Road, ${a.city}`,
        login_username: login ? email : null,
        password_hash: login ? passwordHash : null,
        status: a.status,
        student_limit: 0,
        credits_total: 0,
        credits_used: 0,
        created_at: at(-340 + i * 30),
      };
    });
    const academyIds = await insertRows(client, 'academies', academyRows);
    const ac = {};
    A.forEach((a, i) => {
      ac[a.key] = { ...a, id: academyIds[i], row: academyRows[i] };
    });

    // ---- payments, subscriptions and the credit ledger ----
    const ledger = []; // credit_history rows, worked out in date order per academy
    const balance = {}; // academy key -> { total, used } in the current plan
    const payments = [];

    /** One plan payment (+18% GST on top). Returns the payment id. */
    async function planPayment(
      key,
      { purpose, pkgName, months, day, method, paidBy, status = 'paid', note },
    ) {
      const p = pkg[pkgName];
      const base = p.pricePaise * months;
      const gst = gstFromBase(base);
      const row = {
        academy_id: ac[key].id,
        purpose,
        amount_paise: base + gst,
        base_amount_paise: base,
        gst_paise: gst,
        status,
        method,
        package_id: p.id,
        months,
        created_at: at(day, -30),
        recorded_by_owner_id: null,
        paid_by: null,
        reference: null,
        note: note ?? null,
        razorpay_order_id: null,
        razorpay_payment_id: null,
        razorpay_link_id: null,
        paid_at: null,
        applied_at: null,
      };
      fillMethod(row, { method, paidBy, status, day, key });
      const [id] = await insertRows(client, 'payments', [row]);
      await writeSoldTerms(client, id); // a waiting one can still be paid
      payments.push({ id, ...row });
      return id;
    }

    function fillMethod(row, { method, paidBy, status, day, key }) {
      const tag = `${key}${payments.length + 1}`.toUpperCase();
      if (method === 'manual') {
        if (status === 'paid') {
          row.recorded_by_owner_id = ownerId;
          row.paid_by = paidBy;
          row.reference = paidBy === 'cash' ? null : `REF-${tag}`;
        }
      } else {
        row.razorpay_link_id = `${DEMO_LINK_PREFIX}${tag}`;
        if (status !== 'pending') row.razorpay_order_id = `order_DEMO${tag}`;
        if (status === 'paid') row.razorpay_payment_id = `pay_DEMO${tag}`;
      }
      if (status === 'paid') {
        row.paid_at = at(day);
        row.applied_at = at(day);
      }
    }

    /** Start a plan from a paid payment: subscription + credit grant. */
    async function startPlan(key, { paymentId, pkgName, months, day, endsDay }) {
      const p = pkg[pkgName];
      const credits = p.credits * months;
      const b = balance[key];
      if (b && b.total - b.used > 0) {
        ledger.push({
          key,
          payment_id: paymentId,
          change: -(b.total - b.used),
          reason: 'plan_ended',
          day,
          note: 'Credits left from the old plan end when it is renewed.',
        });
      }
      await client.query(`UPDATE subscriptions SET status = 'ended' WHERE academy_id = $1`, [ac[key].id]);
      const [subId] = await insertRows(client, 'subscriptions', [
        {
          academy_id: ac[key].id,
          package_id: p.id,
          payment_id: paymentId,
          months,
          price_per_month_paise: p.pricePaise,
          total_paise: p.pricePaise * months + gstFromBase(p.pricePaise * months),
          starts_at: at(day),
          ends_at: at(endsDay),
          status: 'active',
          credits_granted: credits,
          created_at: at(day),
        },
      ]);
      balance[key] = { total: credits, used: 0 };
      ledger.push({
        key,
        change: credits,
        reason: 'plan_grant',
        day,
        subscription_id: subId,
        payment_id: paymentId,
      });
      ac[key].subId = subId;
      ac[key].pkg = p;
      ac[key].endsDay = endsDay;
      return subId;
    }

    // Sri Abacus: a year with us (cash, then Razorpay), Standard 6 months.
    let pay = await planPayment('sri', {
      purpose: 'new',
      pkgName: 'Standard',
      months: 6,
      day: -330,
      method: 'manual',
      paidBy: 'cash',
    });
    await startPlan('sri', { paymentId: pay, pkgName: 'Standard', months: 6, day: -330, endsDay: -150 });
    pay = await planPayment('sri', {
      purpose: 'renew',
      pkgName: 'Standard',
      months: 6,
      day: -150,
      method: 'razorpay',
    });
    await startPlan('sri', { paymentId: pay, pkgName: 'Standard', months: 6, day: -150, endsDay: 30 });

    // Genius Abacus Studio: Basic 3 months, then a full year by bank transfer.
    pay = await planPayment('genius', {
      purpose: 'new',
      pkgName: 'Basic',
      months: 3,
      day: -250,
      method: 'manual',
      paidBy: 'upi',
    });
    await startPlan('genius', { paymentId: pay, pkgName: 'Basic', months: 3, day: -250, endsDay: -160 });
    pay = await planPayment('genius', {
      purpose: 'renew',
      pkgName: 'Basic',
      months: 12,
      day: -60,
      method: 'manual',
      paidBy: 'bank_transfer',
    });
    await startPlan('genius', { paymentId: pay, pkgName: 'Basic', months: 12, day: -60, endsDay: 305 });

    // Little Fingers Abacus: Standard 3 months by cheque, moving to Pro next.
    pay = await planPayment('little', {
      purpose: 'new',
      pkgName: 'Standard',
      months: 3,
      day: -80,
      method: 'manual',
      paidBy: 'cheque',
    });
    await startPlan('little', { paymentId: pay, pkgName: 'Standard', months: 3, day: -80, endsDay: 10 });

    // Kids Math: Basic 1 month by UPI, renewed for 3 months on Razorpay, plus +500 credits.
    pay = await planPayment('kids', {
      purpose: 'new',
      pkgName: 'Basic',
      months: 1,
      day: -70,
      method: 'manual',
      paidBy: 'upi',
    });
    await startPlan('kids', { paymentId: pay, pkgName: 'Basic', months: 1, day: -70, endsDay: -40 });
    pay = await planPayment('kids', {
      purpose: 'renew',
      pkgName: 'Basic',
      months: 3,
      day: -40,
      method: 'razorpay',
    });
    await startPlan('kids', { paymentId: pay, pkgName: 'Basic', months: 3, day: -40, endsDay: 50 });

    // Vedic Minds Academy: Basic 1 month in cash, ended 5 days ago; the renewal card failed.
    pay = await planPayment('vedic', {
      purpose: 'new',
      pkgName: 'Basic',
      months: 1,
      day: -35,
      method: 'manual',
      paidBy: 'cash',
    });
    await startPlan('vedic', { paymentId: pay, pkgName: 'Basic', months: 1, day: -35, endsDay: -5 });
    await planPayment('vedic', {
      purpose: 'renew',
      pkgName: 'Basic',
      months: 1,
      day: -6,
      method: 'razorpay',
      status: 'failed',
      note: 'Card declined by the bank.',
    });

    // Bright Beads Centre: Pro 1 month on Razorpay, ends in 3 days, renewal link sent yesterday.
    pay = await planPayment('bright', {
      purpose: 'new',
      pkgName: 'Pro',
      months: 1,
      day: -27,
      method: 'razorpay',
    });
    await startPlan('bright', { paymentId: pay, pkgName: 'Pro', months: 1, day: -27, endsDay: 3 });
    await planPayment('bright', {
      purpose: 'renew',
      pkgName: 'Pro',
      months: 1,
      day: -1,
      method: 'razorpay',
      status: 'pending',
    });

    // Kids Math add-on: +500 Assessment Credits (GST on top), paid on Razorpay.
    {
      const base = 50000;
      const row = {
        academy_id: ac.kids.id,
        purpose: 'addon',
        amount_paise: base + gstFromBase(base),
        base_amount_paise: base,
        gst_paise: gstFromBase(base),
        status: 'paid',
        method: 'razorpay',
        addon_id: addonCredits,
        credits_delta: 500,
        created_at: at(-20, -30),
        recorded_by_owner_id: null,
        paid_by: null,
        reference: null,
        note: null,
        razorpay_order_id: null,
        razorpay_payment_id: null,
        razorpay_link_id: null,
        paid_at: null,
        applied_at: null,
      };
      fillMethod(row, { method: 'razorpay', status: 'paid', day: -20, key: 'kids' });
      const [id] = await insertRows(client, 'payments', [row]);
      payments.push({ id, ...row });
      await insertRows(
        client,
        'subscription_addons',
        [{ subscription_id: ac.kids.subId, addon_id: addonCredits, price_paise: base, quantity: 1 }],
        null,
      );
      balance.kids.total += 500;
      ledger.push({ key: 'kids', change: 500, reason: 'top_up', day: -20, payment_id: id });
    }

    // Little Fingers add-on: +25 Extra Students, paid by UPI (GST on top).
    {
      const base = 40000;
      const row = {
        academy_id: ac.little.id,
        purpose: 'addon',
        amount_paise: base + gstFromBase(base),
        base_amount_paise: base,
        gst_paise: gstFromBase(base),
        status: 'paid',
        method: 'manual',
        addon_id: addonStudents,
        created_at: at(-45, -30),
        recorded_by_owner_id: null,
        paid_by: null,
        reference: null,
        note: null,
        razorpay_order_id: null,
        razorpay_payment_id: null,
        razorpay_link_id: null,
        paid_at: null,
        applied_at: null,
      };
      fillMethod(row, { method: 'manual', paidBy: 'upi', status: 'paid', day: -45, key: 'little' });
      const [id] = await insertRows(client, 'payments', [row]);
      payments.push({ id, ...row });
      await insertRows(
        client,
        'subscription_addons',
        [{ subscription_id: ac.little.subId, addon_id: addonStudents, price_paise: base, quantity: 1 }],
        null,
      );
      ac.little.extraStudents = 25;
    }

    // ---- students ----
    const levelPlan = {
      kids: () => between(0, 3),
      sri: () => between(1, 4),
      vedic: () => between(2, 5),
      bright: () => between(4, 8),
      little: () => between(0, 2),
      genius: () => between(5, 8),
    };
    const studentRows = [];
    let n = 0;
    for (const a of A) {
      for (let i = 0; i < a.students; i += 1) {
        n += 1;
        const first = a.key === 'sri' && i === 0 ? 'Asha' : FIRST[(n * 7) % FIRST.length];
        const last = a.key === 'sri' && i === 0 ? 'Raman' : pick(LAST);
        let status = 'active';
        const phone = `91000${String(n).padStart(5, '0')}`;
        studentRows.push({
          academy_id: ac[a.key].id,
          name: `${first} ${last}`,
          father_name: `${pick(FATHER)} ${last}`,
          mother_name: `${pick(MOTHER)} ${last}`,
          parent_phone: phone,
          whatsapp: phone,
          email: i % 3 === 0 ? `parent${n}@example.com` : null,
          level: a.key === 'sri' && i === 0 ? 3 : levelPlan[a.key](),
          roll_no: `DEMO${n}`, // replaced with AB + (10000 + id) below
          status,
          password_hash: status === 'active' ? passwordHash : null,
          created_at: at(-60 + (n % 50)),
          _key: a.key,
        });
      }
      if (a.key === 'little') {
        // 8 active, 5 waiting for approval = 13 students in all.
        for (let i = a.students; i < 13; i += 1) {
          n += 1;
          const last = pick(LAST);
          const phone = `91000${String(n).padStart(5, '0')}`;
          studentRows.push({
            academy_id: ac.little.id,
            name: `${FIRST[(n * 7) % FIRST.length]} ${last}`,
            father_name: `${pick(FATHER)} ${last}`,
            mother_name: `${pick(MOTHER)} ${last}`,
            parent_phone: phone,
            whatsapp: phone,
            email: null,
            level: between(0, 2),
            roll_no: `DEMO${n}`,
            status: 'waiting_approval',
            password_hash: null,
            created_at: at(-20 + i),
            _key: 'little',
          });
        }
      }
    }
    const studentIds = await insertRows(
      client,
      'students',
      studentRows.map(({ _key, ...row }) => row),
    );
    await client.query(`UPDATE students SET roll_no = 'AB' || (10000 + id)`);
    await client.query(`UPDATE students SET login_username = roll_no WHERE status = 'active'`);
    const students = studentRows.map((s, i) => ({ ...s, id: studentIds[i], skill: 0.55 + rand() * 0.4 }));
    const studentsOf = (key) => students.filter((s) => s._key === key && s.status === 'active');
    const asha = students.find((s) => s.name === 'Asha Raman');
    asha.skill = 0.6;
    await insertRows(client, 'promotions', [
      {
        student_id: asha.id,
        academy_id: ac.sri.id,
        from_level: 2,
        to_level: 3,
        note: 'Passed the level 2 test with 90%.',
        created_at: at(-40),
      },
    ]);

    // Student limits come from the package (Kids Math is full at 50 of 50).
    for (const a of A) {
      if (!ac[a.key].pkg) continue;
      ac[a.key].studentLimit = ac[a.key].pkg.students + (ac[a.key].extraStudents ?? 0);
    }

    // ---- assessments ----
    const QUESTIONS = 20;
    const assessmentPlan = [
      { key: 'sri', name: 'Monthly test: June', levels: [1, 2, 3, 4], day: -120, status: 'closed' },
      { key: 'sri', name: 'Speed round 1', levels: [1, 2, 3, 4], day: -90, status: 'closed' },
      { key: 'sri', name: 'Monthly test: August', levels: [1, 2, 3, 4], day: -60, status: 'closed' },
      { key: 'sri', name: 'Level check', levels: [1, 2, 3, 4], day: -30, status: 'closed' },
      { key: 'sri', name: 'Monthly test: October', levels: [1, 2, 3, 4], day: -12, status: 'closed' },
      { key: 'sri', name: 'Practice paper', levels: [3, 4], day: -2, status: 'sent' },
      { key: 'kids', name: 'Beginners test', levels: [0, 1, 2, 3], day: -25, status: 'closed' },
      { key: 'kids', name: 'Weekly sums', levels: [1], day: -8, status: 'closed' },
      { key: 'bright', name: 'Senior speed test', levels: [4, 5, 6, 7, 8], day: -15, status: 'closed' },
      { key: 'little', name: 'First steps quiz', levels: [0, 1, 2], day: -3, status: 'sent' },
      { key: 'genius', name: 'Advanced practice', levels: [5, 6, 7, 8], day: -20, status: 'closed' },
      { key: 'vedic', name: 'Mid-month check', levels: [2, 3, 4, 5], day: -18, status: 'closed' },
    ];
    let ashaRound = 0;
    const attemptsOut = []; // for the credit ledger
    for (const [i, t] of assessmentPlan.entries()) {
      const [assessmentId] = await insertRows(client, 'assessments', [
        {
          academy_id: ac[t.key].id,
          public_code: `A-${String(i + 1).padStart(4, '0')}`,
          name: t.name,
          levels: t.levels,
          time_limit_minutes: 10,
          question_counts: JSON.stringify({ add_sub: QUESTIONS, multiply: 0, divide: 0 }),
          status: t.status,
          sent_at: at(t.day),
          closed_at: t.status === 'closed' ? at(t.day + 2) : null,
          created_by: ac[t.key].owner,
          created_at: at(t.day, -60),
        },
      ]);
      // The same questions for everyone on a level, copied from the bank.
      const paperByLevel = new Map();
      for (const level of t.levels) {
        const qs = drawQuestions(level, QUESTIONS, true);
        const ids = await insertRows(
          client,
          'assessment_questions',
          qs.map((q, pos) => ({
            assessment_id: assessmentId,
            level,
            position: pos + 1,
            type: q.type,
            numbers: q.numbers,
            answer: q.answer,
            copied_from_question_id: q.id,
          })),
        );
        paperByLevel.set(
          level,
          qs.map((q, pos) => ({ ...q, aqId: ids[pos] })),
        );
      }
      for (const s of studentsOf(t.key)) {
        const level = s === asha && t.day < -40 ? 2 : s.level;
        if (!t.levels.includes(level)) continue;
        let status = rand() < 0.92 ? 'submitted' : 'assigned';
        if (status === 'submitted' && rand() < 0.08) status = 'auto_submitted';
        if (t.status === 'sent' && rand() < 0.35) status = 'assigned';
        if (s === asha) status = 'submitted';
        const row = {
          assessment_id: assessmentId,
          student_id: s.id,
          academy_id: ac[t.key].id,
          status,
          started_at: null,
          submitted_at: null,
          score: null,
          accuracy_percent: null,
          time_taken_seconds: null,
          created_at: at(t.day),
        };
        let score = 0;
        if (status !== 'assigned') {
          const skill = s === asha ? 0.55 + 0.08 * ashaRound++ : s.skill;
          score = Math.min(QUESTIONS, Math.max(2, Math.round(QUESTIONS * skill + between(-2, 2))));
          const taken = status === 'auto_submitted' ? 600 : between(240, 590);
          Object.assign(row, {
            started_at: at(t.day, 120),
            submitted_at: at(t.day, 120 + Math.ceil(taken / 60)),
            score,
            accuracy_percent: Math.round((score / QUESTIONS) * 100),
            time_taken_seconds: taken,
          });
        }
        const [attemptId] = await insertRows(client, 'attempts', [row]);
        if (status === 'assigned') continue;
        await insertRows(
          client,
          'answers',
          markPaper(paperByLevel.get(level), score).map((x) => ({
            attempt_id: attemptId,
            assessment_question_id: x.q.aqId,
            answer_given: x.given,
            is_correct: x.correct,
            time_taken_ms: x.ms,
            answered_at: row.submitted_at,
          })),
          null,
        );
        attemptsOut.push({ key: t.key, assessmentId, attemptId, at: row.submitted_at });
      }
    }

    // Each finished attempt uses 1 credit of the academy's pool.
    for (const x of attemptsOut) {
      ledger.push({
        key: x.key,
        change: -1,
        reason: 'assessment',
        when: x.at,
        assessment_id: x.assessmentId,
        attempt_id: x.attemptId,
      });
      balance[x.key].used += 1;
    }

    // Owner limit changes (each with its reason, like the Limits tab shows).
    const overrides = [];
    // Sri Abacus took a smaller credit pool for a starter offer, so it is at about 82%.
    {
      const target = Math.ceil(balance.sri.used / 0.82);
      overrides.push({
        key: 'sri',
        field: 'credits_total',
        old: balance.sri.total,
        new: target,
        day: -148,
        reason:
          'Starter offer: Standard students at a lower price, with a smaller credit pool, agreed with the academy.',
      });
      ledger.push({
        key: 'sri',
        change: target - balance.sri.total,
        reason: 'owner_change',
        day: -148,
        override: overrides.length - 1,
      });
      balance.sri.total = target;
    }
    // Kids Math: 5 extra seats, then taken back; and 100 goodwill credits.
    overrides.push({
      key: 'kids',
      field: 'student_limit',
      old: 50,
      new: 55,
      day: -30,
      reason: 'Five extra seats for the summer batch.',
      undoneDay: -25,
    });
    overrides.push({
      key: 'kids',
      field: 'student_limit',
      old: 55,
      new: 50,
      day: -25,
      reason: 'Summer batch ended.',
      undoes: overrides.length - 1,
    });
    overrides.push({
      key: 'kids',
      field: 'credits_total',
      old: balance.kids.total,
      new: balance.kids.total + 100,
      day: -15,
      reason: 'Goodwill credits after the app outage.',
    });
    ledger.push({
      key: 'kids',
      change: 100,
      reason: 'owner_change',
      day: -15,
      override: overrides.length - 1,
    });
    balance.kids.total += 100;

    const overrideIds = [];
    for (const o of overrides) {
      const [id] = await insertRows(client, 'limit_overrides', [
        {
          academy_id: ac[o.key].id,
          owner_id: ownerId,
          field: o.field,
          old_value: String(o.old),
          new_value: String(o.new),
          reason: o.reason,
          created_at: at(o.day),
          undone_at: o.undoneDay ? at(o.undoneDay) : null,
          undoes_override_id: o.undoes !== undefined ? overrideIds[o.undoes] : null,
        },
      ]);
      overrideIds.push(id);
    }

    // Credit history in date order, with the balance after each change.
    const running = {};
    const historyRows = ledger
      .map((e) => ({ ...e, when: e.when ?? at(e.day) }))
      .sort((x, y) => x.when - y.when || (y.reason === 'plan_ended') - (x.reason === 'plan_ended'))
      .map((e) => {
        running[e.key] = (running[e.key] ?? 0) + e.change;
        if (running[e.key] < 0) throw new Error(`Demo credits went below 0 for ${e.key}.`);
        const isOwner = e.reason === 'owner_change';
        return {
          academy_id: ac[e.key].id,
          change: e.change,
          reason: e.reason,
          balance_after: running[e.key],
          subscription_id: e.subscription_id ?? null,
          payment_id: e.payment_id ?? null,
          limit_override_id: isOwner ? overrideIds[e.override] : null,
          owner_id: isOwner ? ownerId : null,
          assessment_id: e.assessment_id ?? null,
          attempt_id: e.attempt_id ?? null,
          note: e.note ?? null,
          created_at: e.when,
        };
      });
    await insertRows(client, 'credit_history', historyRows, null);

    // The academy rows now match their plans.
    for (const a of A) {
      const x = ac[a.key];
      if (!x.pkg) continue;
      await client.query(
        `UPDATE academies SET student_limit = $2, credits_total = $3, credits_used = $4, plan_ends_at = $5 WHERE id = $1`,
        [x.id, x.studentLimit, balance[a.key].total, balance[a.key].used, at(x.endsDay)],
      );
    }
    await client.query(`UPDATE academies SET next_package_id = $2 WHERE id = $1`, [ac.little.id, pkg.Pro.id]);
    await client.query(`UPDATE academies SET login_paused_at = $2, login_paused_reason = $3 WHERE id = $1`, [
      ac.genius.id,
      at(-6),
      'Paused at the academy owner’s request during the term break.',
    ]);

    // ---- competitions ----
    const comps = [
      {
        key: 'autumn',
        name: 'Autumn Abacus Cup',
        day: -35,
        from: 9,
        to: 11,
        q: 50,
        minutes: 20,
        seats: 100,
        fee: 10000,
        status: 'results_released',
      },
      {
        key: 'winter',
        name: 'Winter Cup',
        day: -4,
        from: 10,
        to: 12,
        q: 100,
        minutes: 15,
        seats: 200,
        fee: 15000,
        status: 'marked',
      },
      {
        key: 'spring',
        name: 'Spring Championship',
        day: 5,
        from: 10,
        to: 13,
        q: 100,
        minutes: 15,
        seats: 200,
        fee: 15000,
        status: 'registration_open',
      },
      {
        key: 'summer',
        name: 'Summer Junior Open',
        day: 20,
        from: 10,
        to: 12,
        q: 100,
        minutes: 15,
        seats: 150,
        fee: 10000,
        status: 'draft',
      },
    ];
    const compIds = {};
    for (const [i, c] of comps.entries()) {
      const opens = istAt(c.day, c.from);
      const closes = istAt(c.day, c.to);
      const past = c.status === 'marked' || c.status === 'results_released';
      [compIds[c.key]] = await insertRows(client, 'competitions', [
        {
          public_code: `CMP-DEMO${i + 1}`,
          name: c.name,
          description: `${c.name}: an open abacus competition for every level.`,
          exam_opens_at: opens,
          exam_closes_at: closes,
          time_limit_minutes: c.minutes,
          seats: c.seats,
          fee_per_student_paise: c.fee,
          question_count: c.q,
          results_release_at: c.status === 'results_released' ? istAt(c.day + 2, 10) : null,
          results_released_at: c.status === 'results_released' ? istAt(c.day + 2, 10) : null,
          status: c.status,
          registration_closed_at: past ? opens : null,
          marked_at: past ? new Date(closes.getTime() + 10 * 60000) : null,
          created_at: at(c.day - 30),
        },
      ]);
      c.id = compIds[c.key];
      c.opens = opens;
    }

    /** Register students; paid ones are paid per academy (GST inside the fee). */
    async function register(c, entries) {
      const byAcademy = new Map();
      for (const e of entries) {
        if (!byAcademy.has(e.s._key)) byAcademy.set(e.s._key, []);
        byAcademy.get(e.s._key).push(e);
      }
      const regs = [];
      for (const [key, list] of byAcademy) {
        const paidOnes = list.filter((e) => e.paid);
        let paymentId = null;
        if (paidOnes.length) {
          const total = c.fee * paidOnes.length;
          const { baseAmountPaise, gstPaise } = splitGstFromTotal(total);
          const day = Math.min(c.day - 2, -1);
          const method = key === 'sri' ? 'manual' : 'razorpay';
          const row = {
            academy_id: ac[key].id,
            purpose: 'competition_fee',
            amount_paise: total,
            base_amount_paise: baseAmountPaise,
            gst_paise: gstPaise,
            status: 'paid',
            method,
            competition_id: c.id,
            registrations_count: paidOnes.length,
            created_at: at(day, -30),
            recorded_by_owner_id: null,
            paid_by: null,
            reference: null,
            note: null,
            razorpay_order_id: null,
            razorpay_payment_id: null,
            razorpay_link_id: null,
            paid_at: null,
            applied_at: null,
          };
          fillMethod(row, { method, paidBy: 'upi', status: 'paid', day, key });
          [paymentId] = await insertRows(client, 'payments', [row]);
          payments.push({ id: paymentId, ...row });
        }
        for (const e of list) {
          const [regId] = await insertRows(client, 'registrations', [
            {
              competition_id: c.id,
              student_id: e.s.id,
              academy_id: ac[key].id,
              level: e.s.level,
              slot: e.slot,
              paid: e.paid,
              payment_id: e.paid ? paymentId : null,
              registered_at: at(Math.min(c.day - 5, -1)),
            },
          ]);
          regs.push({ ...e, regId });
        }
      }
      return regs;
    }

    /** Give each registration its own paper, and mark the ones who sat. */
    async function sitAndMark(c, regs) {
      const attempts = [];
      for (const r of regs) {
        const qs = drawQuestions(r.s.level, c.q);
        const paperIds = await insertRows(
          client,
          'competition_papers',
          qs.map((q, pos) => ({
            competition_id: c.id,
            registration_id: r.regId,
            level: r.s.level,
            position: pos + 1,
            type: q.type,
            numbers: q.numbers,
            answer: q.answer,
            copied_from_question_id: q.id,
          })),
        );
        if (r.absent) continue;
        const score = r.score ?? Math.min(c.q, Math.round(c.q * r.s.skill + between(-4, 4)));
        const taken = r.time ?? between(c.minutes * 30, c.minutes * 60);
        const started = istAt(c.day, r.slot);
        attempts.push({ r, qs, paperIds, score, taken, started });
      }
      // Ranks per level, like the clock does at exam close.
      const ranks = new Map();
      for (const level of new Set(attempts.map((x) => x.r.s.level))) {
        const inLevel = attempts.filter((x) => x.r.s.level === level);
        const ranked = rankLevelAttempts(
          inLevel.map((x) => ({ id: x.r.regId, score: x.score, timeTakenSeconds: x.taken })),
        );
        for (const [id, rank] of ranked) ranks.set(id, rank);
      }
      const attemptIds = [];
      for (const x of attempts) {
        const [attemptId] = await insertRows(client, 'competition_attempts', [
          {
            registration_id: x.r.regId,
            status: 'marked',
            started_at: x.started,
            submitted_at: new Date(x.started.getTime() + x.taken * 1000),
            score: x.score,
            time_taken_seconds: x.taken,
            rank_in_level: ranks.get(x.r.regId),
          },
        ]);
        attemptIds.push(attemptId);
        await insertRows(
          client,
          'competition_answers',
          markPaper(x.qs, x.score).map((m, i) => ({
            competition_attempt_id: attemptId,
            competition_paper_id: x.paperIds[i],
            answer_given: m.given,
            is_correct: m.correct,
            time_taken_ms: m.ms,
          })),
          null,
        );
      }
      return attemptIds;
    }

    const byId = new Set();
    const choose = (key, count, filter = () => true) =>
      studentsOf(key)
        .filter((s) => filter(s) && !byId.has(s.id))
        .slice(0, count)
        .map((s) => (byId.add(s.id), s));

    // Autumn Abacus Cup: about 20 ranked students, results out, certificates made.
    byId.clear();
    const autumn = comps[0];
    const autumnRegs = await register(
      autumn,
      [...choose('kids', 8), ...choose('sri', 8), ...choose('genius', 4)].map((s, i) => ({
        s,
        paid: true,
        slot: 9 + (i % 2),
      })),
    );
    const autumnAttempts = await sitAndMark(autumn, autumnRegs);
    await insertRows(
      client,
      'certificates',
      autumnAttempts.map((id) => ({ competition_attempt_id: id })),
      null,
    );

    // Winter Cup: 35 paid, 3 did not sit, at least 8 on Level 2 (6+ scoring 25 or more), one tie.
    byId.clear();
    const winter = comps[1];
    const level2 = [...choose('kids', 6, (s) => s.level === 2), ...choose('sri', 4, (s) => s.level === 2)];
    const others = [...choose('kids', 14), ...choose('sri', 8), ...choose('bright', 8)];
    const winterEntries = [...level2, ...others]
      .slice(0, 35)
      .map((s, i) => ({ s, paid: true, slot: 10 + (i % 2) }));
    winterEntries.slice(0, level2.length).forEach((e, i) => {
      e.score = 40 + ((i * 7) % 50); // Level 2 scores all 25 or more
    });
    if (level2.length >= 2) {
      Object.assign(winterEntries[0], { score: 78, time: 700 }); // a tie: same score, same time
      Object.assign(winterEntries[1], { score: 78, time: 700 });
    }
    winterEntries.slice(-3).forEach((e) => {
      e.absent = true;
    });
    await sitAndMark(winter, await register(winter, winterEntries));

    // Spring Championship: registration open, some paid, some not yet.
    byId.clear();
    const spring = comps[2];
    await register(
      spring,
      [...choose('sri', 10), ...choose('little', 6), ...choose('kids', 4)].map((s, i) => ({
        s,
        paid: i % 3 !== 2,
        slot: 10 + (i % 3),
      })),
    );

    // ---- messages ----
    const logs = [];
    const academyFor = (key) => ({ ...ac[key].row, plan_ends_at: at(ac[key].endsDay) });
    const planKey = (key) => at(ac[key].endsDay).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
    function log(
      key,
      trigger,
      channel,
      {
        status = 'sent',
        day = -1,
        periodKey = null,
        detail,
        subject,
        text,
        tries = 1,
        error = null,
        studentId = null,
        recipient = null,
      },
    ) {
      const words = subject ? { subject, text } : reminderMessage(trigger, academyFor(key), detail, at(day));
      const row = ac[key].row;
      logs.push({
        academy_id: ac[key].id,
        student_id: studentId,
        trigger,
        channel,
        status,
        tries,
        period_key: periodKey,
        error,
        recipient: recipient ?? (channel === 'email' ? row.email : row.whatsapp),
        subject: channel === 'email' ? words.subject : null,
        body: words.text,
        whatsapp_template: null,
        created_at: at(day),
        sent_at: status === 'sent' ? at(day, 1) : null,
      });
    }
    // Reminders that are due right now are already "sent", so the reminder check
    // has nothing to send to these made-up contacts.
    for (const a of A) {
      const x = ac[a.key];
      if (!x.pkg || at(x.endsDay) < at(-7)) continue;
      const key = planKey(a.key);
      const plan = planTriggerDue(at(x.endsDay), now);
      const due = [];
      if (plan) due.push({ trigger: plan, periodKey: key });
      if (plan !== 'expired') {
        const used = studentsOf(a.key).length;
        const s = usageTriggerDue(used, x.studentLimit);
        if (s)
          due.push({
            trigger: s,
            periodKey: `students:${key}`,
            detail: { kind: 'students', used, limit: x.studentLimit },
          });
        const c = usageTriggerDue(balance[a.key].used, balance[a.key].total);
        if (c)
          due.push({
            trigger: c,
            periodKey: `credits:${key}`,
            detail: { kind: 'credits', used: balance[a.key].used, limit: balance[a.key].total },
          });
      }
      for (const d of due)
        for (const ch of ['email', 'whatsapp']) log(a.key, d.trigger, ch, { ...d, day: -1 });
    }
    // Older reminders from Vedic's last week, one of them failed for good (3 tries).
    for (const [trigger, day] of [
      ['days_7', -12],
      ['days_3', -8],
      ['days_1', -6],
    ]) {
      log('vedic', trigger, 'email', { day, periodKey: planKey('vedic') });
      log(
        'vedic',
        trigger,
        'whatsapp',
        trigger === 'days_3'
          ? {
              day,
              periodKey: planKey('vedic'),
              status: 'failed',
              tries: 3,
              error: 'WhatsApp number not reachable.',
            }
          : { day, periodKey: planKey('vedic') },
      );
    }
    // Owner messages, a WhatsApp to a parent, login details and exam details.
    log('sri', 'owner_message', 'email', {
      day: -9,
      subject: 'Spring Championship registrations',
      text: 'Hello Srinivasan,\n\nRegistrations for the Spring Championship are open. Please register your students before the exam day.\n\nMarkitech',
    });
    log('little', 'owner_message', 'email', {
      day: -2,
      status: 'failed',
      error: 'Mailbox is full.',
      subject: 'Your move to Pro',
      text: 'Hello Deepa,\n\nYour plan moves to Pro at the next renewal. Reply if you have any questions.\n\nMarkitech',
    });
    // The Owner pressed Remind: an email (this academy has no phone for alerts yet).
    log('vedic', 'manual_whatsapp', 'email', {
      day: -3,
      subject: 'Your Abacus Online plan has ended',
      text: 'Hello Anitha, your Abacus Online plan has ended. Renew it to keep using the app.',
    });
    // Asha's login details went to her parent.
    for (const ch of ['email', 'whatsapp']) {
      log('sri', 'login_details', ch, {
        day: -100,
        studentId: asha.id,
        recipient: ch === 'email' ? (asha.email ?? `parent${asha.id}@example.com`) : asha.whatsapp,
        subject: 'Asha Raman’s Abacus Online login',
        text: `Hello,\n\nAsha's login for the Abacus Online app is ready. The username is the roll number.\n\nSri Abacus`,
      });
    }
    log('genius', 'login_details', 'email', {
      day: -60,
      subject: 'Your Abacus Online login',
      text: 'Hello Harini,\n\nYour academy login is ready. Your username is your email address.\n\nMarkitech',
    });
    log('sri', 'competition_exam_details', 'whatsapp', {
      day: -5,
      subject: 'x',
      text: 'Winter Cup exam details are ready in the academy app.',
    });
    await insertRows(client, 'notification_logs', logs, null);

    await client.query('COMMIT');
    return {
      academies: A.length,
      students: students.length,
      assessments: assessmentPlan.length,
      attempts: attemptsOut.length,
      payments: payments.length,
      competitions: comps.length,
      messages: logs.length,
    };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  }
}

// ---- command line --------------------------------------------------------

async function main() {
  const { getClient, pool } = await import('../config/db.js');
  const reset = process.argv.includes('--reset');
  const client = await getClient();
  try {
    const made = await seedDemo(client, { reset });
    console.log('Demo data loaded:', made);
    console.log(`Every demo login uses the password from DEMO_PASSWORD (default ${DEMO_PASSWORD_DEFAULT}).`);
  } finally {
    client.release();
    await pool.end();
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main().catch((err) => {
    console.error(err.message);
    process.exit(1);
  });
}
