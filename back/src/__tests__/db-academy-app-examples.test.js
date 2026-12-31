// AOS26: the example answers the Academy app's tests are built on. This file
// checks that the real server still answers like them: the same keys and kinds of
// values, and the same status and code for every refusal. (The Student app has
// the same: db-student-app-examples.test.js.)
//
// The app repo holds a copy: aos_academy_app/testing/server_examples.json. When an
// answer changes on purpose, write the examples again, run `npm run format`, then copy the file:
//   AOS26_WRITE_EXAMPLES=1 AOS26_DB_TEST=1 node --test src/__tests__/db-academy-app-examples.test.js
// Skipped unless AOS26_DB_TEST=1 (npm run test:db uses in-memory PGlite).

import { test, before, after, mock } from 'node:test';
import assert from 'node:assert/strict';
import { randomInt } from 'node:crypto';
import request from 'supertest';
import { checkExamples, routesWithoutExample } from './helpers/examples.js';
import { skip, testWorld } from './helpers/world.js';
import { xlsxFile } from './helpers/xlsx.js';

const file = new URL('./academy-app-examples.json', import.meta.url);
const DAY = 864e5;
const PASSWORD = 'first-password';

let world;
let academyId;
let api;
let email;
const real = {};
const calls = [];

before(async () => {
  if (skip) return;
  world = await testWorld('AEX');
  const { config } = await import('../config/env.js');
  const { razorpay } = await import('../services/razorpay.service.js');
  const { hashPassword } = await import('../services/password.service.js');
  Object.assign(config.razorpay, { keyId: 'rzp_test_x', keySecret: 'secret' });
  // A fake Razorpay: every new link gets its own id, and nobody has paid yet.
  let links = 0;
  razorpay.fetch = async (url, { method }) => {
    const id = method === 'GET' ? url.split('/').at(-1) : `plink_${world.stamp}_${(links += 1)}`;
    return { ok: true, json: async () => ({ id, short_url: `https://rzp.io/i/${id}`, status: 'created' }) };
  };

  await world.questions();
  const order = randomInt(1000, 30000); // no two packages may share one
  const pack = (name, price_per_month_paise, credits_per_month, sort_order) =>
    world.insert('packages', {
      name: `${name} ${world.stamp}`,
      price_per_month_paise,
      student_limit: 100,
      credits_per_month,
      sort_order,
    });
  const starter = await pack('Starter', 50000, 50, order);
  await pack('Standard', 100000, 500, order + 1);
  await world.insert('addons', {
    name: `+500 credits ${world.stamp}`,
    price_paise: 50000,
    extra_students: 0,
    extra_credits: 500,
  });
  email = `examples-${world.stamp}@test.local`.toLowerCase();
  academyId = await world.academy({
    name: 'Sri Abacus Academy',
    whatsapp: '9876543210',
    address: '1 Main Road',
    logo_url: 'data:image/png;base64,iVBORw0KGgo=',
    email,
    login_username: email,
    password_hash: await hashPassword(PASSWORD),
  });
  await world.insert('subscriptions', {
    academy_id: academyId,
    package_id: starter,
    months: 1,
    price_per_month_paise: 50000,
    total_paise: 59000,
    starts_at: new Date(Date.now() - DAY),
    ends_at: new Date(Date.now() + 30 * DAY),
  });
  api = world.asAcademy(academyId);
});

after(async () => world?.close());

/**
 * Keeps the answer under a name and gives back its body. Every academy sees all
 * packages, add-ons and competitions, so for those [list] keeps only the rows
 * made here: another test file may share this database.
 */
async function keep(name, call, list) {
  calls.push({ method: call.method, url: call.url });
  const { status, body } = await call;
  if (list) body[list] = body[list].filter((row) => row.name.includes(world.stamp));
  // A login token never goes into the saved examples.
  real[name] = { status, body: body.token ? { ...body, token: 'a-login-token' } : body };
  return body;
}

async function studentsAndMessages() {
  const form = {
    name: 'Kavin',
    fatherName: 'Kumar',
    motherName: 'Lata',
    parentPhone: '9876500001',
    whatsapp: '9876500001',
    email: `kavin-${world.stamp}@test.local`.toLowerCase(),
    level: 1,
  };
  const { student } = await keep('students: add, not approved', api.post('/students', form));
  await keep('students: approve', api.post(`/students/${student.id}/approve`));
  await keep('students: list', api.get('/students'));
  await keep('students: change details', api.put(`/students/${student.id}`, { ...form, name: 'Kavin R' }));
  await keep('students: send the login again', api.post(`/students/${student.id}/login`));
  await keep('students: archive', api.post(`/students/${student.id}/archive`));
  await keep('students: unarchive', api.post(`/students/${student.id}/unarchive`));
  const level = { studentIds: [student.id], toLevel: 3, reason: 'Joined late' };
  await keep('students: change level', api.post('/students/level', level));
  await api.post('/students', { ...form, name: 'Latha', email: `latha-${world.stamp}@test.local` }); // left waiting
}

async function assessments([asha, bala, chitra, divya]) {
  const draft = {
    name: 'Weekly 14',
    timeLimitMinutes: 10,
    endsAt: new Date(Date.now() + 2 * DAY).toISOString(),
    studentIds: [asha, bala, chitra],
    countsByLevel: { 2: { add_sub: 1 } },
  };
  await keep('assessments: form', api.get('/assessments/new'));
  const { assessment } = await keep('assessments: save a draft', api.post('/assessments', draft));
  const path = `/assessments/${assessment.id}`;
  await keep('assessments: change a draft', api.put(path, draft));
  await world.query('UPDATE academies SET credits_total = 1 WHERE id = $1', [academyId]);
  await keep('assessments: send, short of credits', api.post(`${path}/send`));
  await world.query('UPDATE academies SET credits_total = 100 WHERE id = $1', [academyId]);
  await keep('assessments: send', api.post(`${path}/send`));
  await keep('assessments: add students', api.post(`${path}/students`, { studentIds: [divya] }));
  await keep('assessments: remove a student', api.delete(`${path}/students/${divya}`));
  // Asha takes it, Bala is still inside, Chitra hasn't started.
  const take = async (studentId) => {
    const child = world.asStudent(academyId, studentId);
    const { toTake } = (await child.get('/tests')).body;
    const test = `/tests/${toTake[0].id}`;
    const { questions } = (await child.post(`${test}/start`, { phoneKey: 'phone-1' })).body;
    return { child, test, question: questions[0].id };
  };
  const { child, test: mine, question } = await take(asha);
  await child.put(`${mine}/answers/${question}`, { phoneKey: 'phone-1', answer: 3, secondsLeft: 500 });
  await child.post(`${mine}/hand-in`, { phoneKey: 'phone-1' });
  await take(bala);
  await keep('assessments: one', api.get(path));
  await keep('assessments: remind', api.post(`${path}/remind`));
  const endsAt = new Date(Date.now() + 3 * DAY).toISOString();
  await keep('assessments: move the end time', api.post(`${path}/end-time`, { endsAt }));
  await keep('assessments: list', api.get('/assessments'));
  const { levels } = await keep('assessments: results', api.get(`${path}/results`));
  await keep('assessments: an attempt', api.get(`/attempts/${levels[0].rows[0].attemptId}`));
  await keep('assessments: close', api.post(`${path}/close`));
}

async function competitions([asha, bala, chitra]) {
  const owner = await world.owner();
  const full = await world.competition(owner, { seats: 1 });
  const id = await world.competition(owner, { name: `State Open ${world.stamp}` });
  const path = `/competitions/${id}`;
  const entry = (studentId) => ({ studentId, slot: 10 });
  await keep(
    'competitions: register, seats full',
    api.post(`/competitions/${full}/registrations`, { registrations: [entry(asha), entry(bala)] }),
  );
  const { registrations } = await keep(
    'competitions: register',
    api.post(`${path}/registrations`, { registrations: [asha, bala, chitra].map(entry) }),
  );
  const [first, second, third] = registrations.map((r) => r.id);
  await keep('competitions: students to register', api.get(`${path}/students`));
  await keep('competitions: entries', api.get(`${path}/registrations`));
  await keep('competitions: move the slot', api.put(`${path}/registrations/${first}`, { slot: 11 }));
  await keep('competitions: withdraw', api.delete(`${path}/registrations/${third}`));
  const link = await keep('competitions: pay', api.post(`${path}/pay`, { registrationIds: [first, second] }));
  await keep('payments: waiting', api.get(`/payments/${link.paymentId}`));
  await keep('home: activity', api.get('/home/activity')); // while entries are unpaid

  await world.query('UPDATE registrations SET paid = true WHERE competition_id = $1', [id]);
  await world.insert('competition_attempts', {
    registration_id: first,
    status: 'marked',
    started_at: new Date(Date.now() - DAY),
    submitted_at: new Date(Date.now() - DAY),
    time_taken_seconds: 1120,
    score: 1,
    rank_in_level: 1,
  });
  await world.query(
    `UPDATE competitions SET status = 'results_released', results_released_at = now() WHERE id = $1`,
    [id],
  );
  await keep('competitions: list', api.get('/competitions'), 'competitions');
  await keep('competitions: results', api.get(`${path}/results`));
}

async function plan() {
  await keep('plan', api.get('/plan'));
  const { options } = await keep('plan: renew quote', api.get('/plan/renew'));
  const renew = (expectedAmountPaise) => api.post('/plan/renew', { months: 1, expectedAmountPaise });
  await keep('plan: renew, the price changed', renew(1));
  const { packages } = await keep('plan: packages', api.get('/plan/packages'), 'packages');
  const other = packages.find((p) => p.name === `Standard ${world.stamp}`);
  await keep(
    'plan: change package',
    api.post('/plan/change-package', { packageId: other.id, expectedAmountPaise: other.quote.amountPaise }),
  );
  await keep('plan: renew, another payment waiting', renew(options[0].amountPaise));
  await world.query(`UPDATE payments SET status = 'failed' WHERE academy_id = $1 AND purpose = 'upgrade'`, [
    academyId,
  ]);
  await keep('plan: renew', renew(options[0].amountPaise));
  const { addons } = await keep('plan: add-ons', api.get('/plan/addons'), 'addons');
  const [addon] = addons;
  await keep(
    'plan: buy an add-on',
    api.post('/plan/addons', { addonId: addon.id, expectedAmountPaise: addon.amountPaise }),
  );
}

/** Its receipt, and the PDF a browser gets at the address (D-91). */
async function receipt() {
  const { rows } = await world.query(
    `UPDATE payments SET status = 'paid', paid_at = now()
      WHERE academy_id = $1 AND purpose = 'competition_fee' RETURNING id`,
    [academyId],
  );
  const { path } = await keep('payments: receipt', api.get(`/payments/${rows[0].id}/receipt`));
  const pdf = await request(world.app).get(path).responseType('blob');
  assert.equal(pdf.status, 200);
  assert.equal(pdf.body.subarray(0, 5).toString(), '%PDF-');
}

async function login() {
  const auth = (path, body) => request(world.app).post(`/api/academy/auth/${path}`).send(body);
  await keep('login: wrong password', auth('login', { email, password: 'not-this-one' }));
  const set = (columns) => world.query(`UPDATE academies SET ${columns} WHERE id = $1`, [academyId]);
  await set(`locked_until = now() + interval '10 minutes'`);
  await keep('login: locked', auth('login', { email, password: PASSWORD }));
  await set(`locked_until = NULL, login_paused_at = now(), login_paused_reason = 'Fees are due'`);
  await keep('login: paused', auth('login', { email, password: PASSWORD }));
  await set('login_paused_at = NULL, login_paused_reason = NULL');
  await keep('login', auth('login', { email, password: PASSWORD }));
  await keep('login: forgot password', auth('forgot-password', { email }));
  await keep('me', api.get('/auth/me'));
  await keep('profile', api.get('/profile'));
  await keep('phone: register', api.put('/phone', { token: `phone-${world.stamp}` }));
  await keep('profile: logo', api.get('/profile/logo'));
}

async function imports() {
  const row = (name, phone, level) => [name, 'Raj', 'Devi', phone, '', 'raj@test.local', level];
  const book = xlsxFile([
    ["Student's name", "Father's name", "Mother's name", 'Parent phone', 'WhatsApp', 'Email', 'Level'],
    row('Farah', 9876500003, 'Level 2'),
    row('Gita', '98765', ''),
    row('Farah', 9876500003, 'Level 2'),
  ]);
  const body = { file: book.toString('base64') };
  await world.query('UPDATE academies SET student_limit = 1 WHERE id = $1', [academyId]);
  await keep('students: check an import, no place left', api.post('/students/import/check', body));
  await world.query('UPDATE academies SET student_limit = 100 WHERE id = $1', [academyId]);
  await keep('students: check an import', api.post('/students/import/check', body));
  const { added } = await keep('students: import', api.post('/students/import', body));
  const notAStudent = { file: Buffer.from('Name,Level').toString('base64') };
  await keep('students: import, not Excel', api.post('/students/import', notAStudent));
  const [asha] = (await api.get('/students?status=active')).body.students;
  await keep(
    'students: approve several',
    api.post('/students/approve', { studentIds: [added[0].id, asha.id] }),
  );
}

/** What the app is told when it may not do something, with the ways out it offers. */
async function refusals([asha, bala]) {
  await world.query('UPDATE academies SET student_limit = 1 WHERE id = $1', [academyId]);
  const eka = {
    name: 'Eka',
    fatherName: 'Raj',
    motherName: 'Devi',
    parentPhone: '9876500002',
    whatsapp: '9876500002',
    email: `eka-${world.stamp}@test.local`,
    level: 1,
  };
  await keep('students: add, no place left', api.post('/students', eka));
  await keep(
    'promote: moved since',
    api.post('/promote', { studentIds: [asha], fromLevels: { [asha]: 2 }, reason: 'Term 1' }),
  );
  await world.query(`UPDATE academies SET plan_ends_at = now() - interval '1 day' WHERE id = $1`, [
    academyId,
  ]);
  await keep('plan ended: promote', api.post('/promote', { studentIds: [bala], reason: 'Term 1' }));
  const { name } = (await api.get(`/students/${asha}`)).body.student;
  await keep('students: delete, has history', api.delete(`/students/${asha}`, { confirmName: name }));
}

/** Home for today, the exam day, groups and the other calls nothing above makes. */
async function today([asha, bala, chitra]) {
  // Bala missed two tests, and one that Chitra still has to take ends on the exam day.
  const test = async (name, studentId, columns) => {
    const id = await world.insert('assessments', {
      academy_id: academyId,
      public_code: `${name} ${world.stamp}`,
      name,
      levels: [2],
      time_limit_minutes: 10,
      question_counts: { add_sub: 1 },
      sent_at: new Date(Date.now() - DAY),
      ...columns,
    });
    await world.insert('attempts', {
      assessment_id: id,
      student_id: studentId,
      academy_id: academyId,
      level: 2,
      status: 'assigned',
    });
  };
  const over = { status: 'closed', ends_at: new Date(), closed_at: new Date() };
  await test('Weekly 12', bala, over);
  await test('Weekly 13', bala, over);

  const exam = await world.competition(await world.owner(), { name: `City Open ${world.stamp}` });
  const path = `/competitions/${exam}`;
  const entries = [asha, bala].map((studentId) => ({ studentId, slot: 10 }));
  const { registrations } = (await api.post(`${path}/registrations`, { registrations: entries })).body;
  const registrationIds = registrations.map((r) => r.id);
  await keep(
    'competitions: move several slots',
    api.put(`${path}/registrations`, { registrationIds, slot: 11 }),
  );
  await world.query('UPDATE registrations SET paid = true WHERE competition_id = $1', [exam]);
  const { rows } = await world.query('SELECT exam_opens_at FROM competitions WHERE id = $1', [exam]);
  const opens = new Date(rows[0].exam_opens_at).getTime();
  await test('Weekly 16', chitra, { status: 'sent', ends_at: new Date(opens + 8 * 3600e3) });
  mock.timers.enable({ apis: ['Date'], now: opens + 60e3 }); // the exam has just opened
  await keep('home: today', api.get('/home/today'));
  await keep('competitions: exam day', api.get(`${path}/exam-day`));
  mock.timers.reset();

  const { group } = await keep(
    'groups: add',
    api.post('/groups', { name: 'Evening', studentIds: [asha, bala] }),
  );
  await keep(
    'groups: change',
    api.put(`/groups/${group.id}`, {
      name: 'Evening 6 pm',
      addStudentIds: [chitra],
      removeStudentIds: [bala],
    }),
  );
  await keep('groups: move a student', api.put(`/students/${bala}/group`, { groupId: group.id }));
  await keep('groups: list', api.get('/groups'));
  await keep('groups: one', api.get(`/groups/${group.id}`));
  await keep('groups: delete', api.delete(`/groups/${group.id}`));
  await keep('students: kinds of sums', api.get(`/students/${asha}/sums`));
  await keep('announcements: send', api.post('/announcements', { text: 'No class on Friday.' }));
  const [waiting] = (await api.get('/students?status=waiting_approval')).body.students;
  await keep('students: delete', api.delete(`/students/${waiting.id}`, { confirmName: waiting.name }));
}

test('the real server answers like the examples of the Academy app', { skip }, async (t) => {
  const students = await world.students(academyId, 4);
  await studentsAndMessages();
  await login();
  await keep('home', api.get('/home'));
  await assessments(students);
  await keep('promote: list', api.get('/promote'));
  await competitions(students);
  await plan();
  await receipt();
  await keep('promote', api.post('/promote', { studentIds: [students[0]], reason: 'Term 1' }));
  await keep('students: one', api.get(`/students/${students[0]}`)); // with results, a Level change and a certificate
  await keep('messages: sent', api.get('/promote/messages'));
  await today(students);
  await imports();
  await refusals(students);
  const passwords = { currentPassword: PASSWORD, newPassword: 'second-password' };
  await keep('login: change password', api.post('/auth/change-password', passwords));

  await checkExamples(t, file, real);
  await t.test('every route of the Academy app has an example', () => {
    // The website's page behind the emailed link resets the password, not the app.
    assert.deepEqual(routesWithoutExample('academy', calls), ['POST /reset-password']);
  });
});
