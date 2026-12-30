// AOS26: the Student import's rules without a database (#217): which rows of an
// Excel file are good, what is said about the others, and what fits.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { IMPORT_HEADINGS, judgeSheet, levelFromText, planImport } from '../services/student.import.js';
import { fileBytes, MAX_FILE_BYTES, readXlsx, unpackedBytes } from '../services/xlsx.reader.js';
import { xlsxFile } from './helpers/xlsx.js';

const priya = ['Priya R', 'Ravi', 'Meena', '9876543210', '9876543211', 'ravi@example.com', 'Level 3'];
const read = (rows) => readXlsx(xlsxFile(rows), { maxRows: 501 });
const judge = async (rows) => judgeSheet((await read([IMPORT_HEADINGS, ...rows])).rows);
const code = (wanted) => (err) => err.code === wanted;

test('a good row becomes a student, however Excel saved its cells', async () => {
  const { good, toFix } = await judge([
    priya,
    [], // an empty row in the middle is skipped, and the next keeps its own number
    ['Arun R', 'Ravi', 'Meena', 9876543210, '', ' Ravi@Example.com ', 3],
  ]);
  assert.deepEqual(toFix, []);
  assert.deepEqual(good, [
    {
      row: 2,
      student: {
        name: 'Priya R',
        fatherName: 'Ravi',
        motherName: 'Meena',
        parentPhone: '9876543210',
        whatsapp: '9876543211',
        email: 'ravi@example.com',
        level: 3,
      },
    },
    {
      row: 4,
      student: {
        name: 'Arun R',
        fatherName: 'Ravi',
        motherName: 'Meena',
        parentPhone: '9876543210',
        whatsapp: '9876543210', // empty: the parent phone
        email: 'ravi@example.com',
        level: 3,
      },
    },
  ]);
});

test('a row with mistakes says every one of them, in order', async () => {
  const { good, toFix } = await judge([
    ['பிரியா', '', 'Meena', '98765', '', 'ravi', 'Level 12'],
    ['Arun R', 'Ravi', 'Meena', '9876543210', '123', 'ravi@example.com', ''],
  ]);
  assert.deepEqual(good, []);
  assert.deepEqual(toFix, [
    {
      row: 2,
      name: 'பிரியா',
      reasons: [
        "Student's name can only have English letters, spaces and . ' -",
        "Father's name is missing.",
        'Parent phone: Enter a 10-digit mobile number.',
        'Email: Enter an email like name@example.com.',
        '"Level 12" is not a level. Use Pre-level or Level 1 to Level 8.',
      ],
    },
    {
      row: 3,
      name: 'Arun R',
      reasons: ['WhatsApp: Enter a 10-digit mobile number.', 'Level is missing.'],
    },
  ]);
});

test('columns are found by their headings, in any order, and extra ones are left alone', async () => {
  const { rows } = await read([
    ['S.No', 'LEVEL', 'Email ID', 'Mobile Number', 'whatsapp no.', 'Mother Name', 'Father Name', 'Name'],
    [1, 'L2', 'ravi@example.com', '+91 98765 43210', '09876543211', 'Meena', 'Ravi', 'Priya R'],
    [2], // a serial number alone is not a student
  ]);
  const { good, toFix } = judgeSheet(rows);
  assert.deepEqual(toFix, []);
  assert.equal(good.length, 1);
  assert.equal(good[0].student.name, 'Priya R');
  assert.equal(good[0].student.parentPhone, '9876543210');
  assert.equal(good[0].student.whatsapp, '9876543211');
  assert.equal(good[0].student.level, 2);
});

test('a missing heading is named; a sheet with no students is refused', async () => {
  const { rows } = await read([
    ["Student's name", 'Level'],
    ['Priya', 2],
  ]);
  assert.throws(
    () => judgeSheet(rows),
    (err) =>
      err.code === 'HEADINGS_MISSING' &&
      err.message.includes("Father's name, Mother's name, Parent phone, WhatsApp, Email"),
  );
  assert.throws(() => judgeSheet([]), code('NO_STUDENTS'));
  await assert.rejects(judge([]), code('NO_STUDENTS'));
});

test('each way to write a level', () => {
  for (const [text, level] of [
    ['Pre-level', 0],
    ['pre level', 0],
    ['Z Level', 0],
    ['0', 0],
    ['Level 1', 1],
    ['level-8', 8],
    ['L 4', 4],
    ['7', 7],
    ['9', null],
    ['3.5', null],
    ['Level', null],
    ['', null],
  ]) {
    assert.equal(levelFromText(text), level, `"${text}"`);
  }
});

const now = new Date('2026-12-27T06:00:00Z');
const academy = {
  name: 'Sri Abacus',
  status: 'active',
  plan_ends_at: '2027-01-20T00:00:00Z',
  student_limit: 3,
};
const student = (name, parentPhone = '9876543210') => ({ name, parentPhone, level: 1 });

test('the same name and parent phone is skipped; a brother or sister is not', () => {
  const sheet = {
    good: [
      { row: 2, student: student('Priya R') },
      { row: 3, student: student('priya  r') },
      { row: 4, student: student('Arun R') },
      { row: 5, student: student('Old Boy') },
      { row: 6, student: student('Priya R', '9000000000') },
    ],
    toFix: [],
  };
  const saved = [
    { name: 'ARUN R', parent_phone: '9876543210', roll_no: 'AB10042', status: 'active' },
    { name: 'Old Boy', parent_phone: '9876543210', roll_no: 'AB10001', status: 'archived' },
  ];
  const plan = planImport(sheet, { academy, used: 1, students: saved }, { audience: 'academy', now });
  assert.deepEqual(
    plan.ready.map((r) => r.row),
    [2, 6],
  );
  assert.deepEqual(plan.skipped, [
    { row: 3, name: 'priya  r', reason: 'The same student as row 2.' },
    { row: 4, name: 'Arun R', reason: 'Already in your academy (AB10042).' },
    { row: 5, name: 'Old Boy', reason: 'Already in your academy (AB10001, archived).' },
  ]);
  assert.deepEqual(plan.places, { used: 1, limit: 3, free: 2 });
  assert.equal(plan.refusal, null); // exactly fits
});

test('one place too few refuses the whole file, in the words of who asks', () => {
  const sheet = { good: [2, 3].map((row) => ({ row, student: student(`Kid ${'ab'[row - 2]}`) })), toFix: [] };
  const facts = { academy, used: 2, students: [] };
  const app = planImport(sheet, facts, { audience: 'academy', now }).refusal;
  assert.equal(app.code, 'STUDENT_LIMIT');
  assert.match(app.message, /^This file adds 2 students and you have only 1 student place left\./);
  assert.deepEqual(app.details.offers, ['buy_addon', 'change_package']);
  const owner = planImport(sheet, facts, { audience: 'owner', now }).refusal;
  assert.match(owner.message, /this academy has only 1 student place left\. Raise the limit/);
});

test('an ended plan is refused with Renew, before the places are counted', () => {
  const sheet = { good: [{ row: 2, student: student('Priya R') }], toFix: [] };
  const ended = { ...academy, plan_ends_at: '2026-12-01T00:00:00Z', student_limit: 0 };
  const { refusal } = planImport(
    sheet,
    { academy: ended, used: 0, students: [] },
    { audience: 'academy', now },
  );
  assert.equal(refusal.code, 'NOT_ACTIVE');
  assert.deepEqual(refusal.details.offers, ['renew']);
});

test('a file that is not .xlsx, is too big or would take too much is refused', async () => {
  assert.throws(() => fileBytes(undefined), code('REQUIRED'));
  assert.throws(() => fileBytes(Buffer.alloc(MAX_FILE_BYTES + 3).toString('base64')), code('FILE_TOO_BIG'));
  assert.equal(fileBytes(Buffer.alloc(MAX_FILE_BYTES).toString('base64')).length, MAX_FILE_BYTES);
  for (const file of [
    Buffer.from('Name,Level\r\nPriya,3\r\n,,,,,,,,'), // a CSV
    Buffer.from('d0cf11e0a1b11ae1000000000000000000000000000000000000', 'hex'), // an old .xls, or one with a password
    Buffer.from('PK'),
    xlsxFile([['Name']]).subarray(0, 200), // cut short
  ]) {
    await assert.rejects(readXlsx(file, { maxRows: 501 }), code('NOT_EXCEL'));
  }
  const bomb = xlsxFile([['Name']]);
  bomb.writeUInt32LE(500 * 1024 * 1024, bomb.indexOf(Buffer.from([0x50, 0x4b, 1, 2])) + 24);
  assert.ok(unpackedBytes(bomb) > 500 * 1024 * 1024);
  await assert.rejects(readXlsx(bomb, { maxRows: 501 }), code('FILE_TOO_BIG'));
});

test('rows are counted without the empty ones', async () => {
  const rows = [['Name'], ...Array.from({ length: 4 }, () => []), ['a'], ['b']];
  assert.equal((await readXlsx(xlsxFile(rows), { maxRows: 3 })).tooManyRows, false);
  assert.equal((await readXlsx(xlsxFile(rows), { maxRows: 2 })).tooManyRows, true);
});

test('the template has the headings, and adds nobody as it is', async () => {
  const file = await readFile(new URL('../assets/AOS26-student-import-template.xlsx', import.meta.url));
  const { rows } = await readXlsx(file, { maxRows: 501 });
  assert.deepEqual(rows, [{ row: 1, cells: IMPORT_HEADINGS }]);
  assert.throws(() => judgeSheet(rows), code('NO_STUDENTS'));
});
