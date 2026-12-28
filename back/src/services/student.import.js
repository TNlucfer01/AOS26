// AOS26: Student import (spec app#198, ticket #217): many Students from one
// Excel file, for the Academy app and the Owner's website alike (D-90).
//
// The good rows are added; a row with a mistake is listed with its reasons and
// not added. A row is judged by the form's own rules (student.input.js), and
// whether the academy may add Students at all by Academy standing (D-70).
//
//   checkImport(academyId, file, audience)   -> what would happen; saves nothing
//   importStudents(academyId, file, audience) -> adds the good rows, all together
//
// Both read the file again and decide with planImport, the second one with the
// academy locked. A Student already in the academy is skipped, so sending a
// file twice, or the whole corrected file, adds nobody twice.

import { AppError } from '../utils/httpError.js';
import { studentStore } from '../models/student.model.js';
import { assertCan } from './academy.standing.js';
import { LEVELS, levelName } from './question.rules.js';
import { STUDENT_CHECKS } from './student.input.js';
import { fileBytes, readXlsx } from './xlsx.reader.js';

export const MAX_IMPORT_ROWS = 500;

/**
 * The columns, with the heading the template shows first. Any of the headings
 * finds the column, in any order, whatever its capitals, spaces and marks.
 */
const COLUMNS = {
  name: ["Student's name", 'Student name', 'Name', 'Full name', 'Name of the student'],
  fatherName: ["Father's name", 'Father name', 'Father'],
  motherName: ["Mother's name", 'Mother name', 'Mother'],
  parentPhone: [
    'Parent phone',
    "Parent's phone",
    'Parent contact',
    'Phone',
    'Phone number',
    'Mobile',
    'Mobile number',
  ],
  whatsapp: ['WhatsApp', 'WhatsApp number', 'WhatsApp no'],
  email: ['Email', 'Parent email', "Parent's email", 'Email address', 'Email id'],
  level: ['Level'],
};
export const IMPORT_HEADINGS = Object.values(COLUMNS).map(([heading]) => heading);

const plain = (text) => text.toLowerCase().replace(/[^a-z]/g, '');

/** Where each column is on the heading row, or a refusal that names the missing ones. */
function findColumns(headings) {
  const found = headings.map(plain);
  const at = {};
  const missing = [];
  for (const [field, names] of Object.entries(COLUMNS)) {
    // The template's own heading wins over a looser one ("Parent phone" over "Phone").
    const index = names.map((n) => found.indexOf(plain(n))).find((i) => i >= 0);
    if (index === undefined) missing.push(names[0]);
    else at[field] = index;
  }
  if (missing.length) {
    throw new AppError(
      400,
      'HEADINGS_MISSING',
      `The first row needs ${missing.length === 1 ? 'this heading' : 'these headings'} too: ${missing.join(', ')}. The template has them all.`,
      'file',
    );
  }
  return at;
}

/** "Level 3", "L3", "3" -> 3; "Pre-level", "Z Level", "0" -> 0; anything else null. */
export function levelFromText(text) {
  const t = text.toLowerCase().replace(/[\s._-]/g, '');
  if (['prelevel', 'pre', 'zlevel', 'z'].includes(t)) return 0;
  const digits = /^(?:level|l)?(\d+)$/.exec(t)?.[1];
  const level = digits === undefined ? null : Number(digits);
  return LEVELS.includes(level) ? level : null;
}

/** The words for one mistake in a row: which detail, and what is wrong with it. */
function mistakeWords(field, value, err) {
  const heading = COLUMNS[field][0];
  if (value === '') return `${heading} is missing.`;
  if (field === 'level') {
    return `"${value.slice(0, 30)}" is not a level. Use ${levelName(LEVELS[0])} or ${levelName(1)} to ${levelName(LEVELS.at(-1))}.`;
  }
  return err.message.startsWith(heading) ? err.message : `${heading}: ${err.message}`;
}

/** One row checked as the form would: { row, student } or { row, name, reasons }. */
function judgeRow({ row, cells }, at) {
  const typed = Object.fromEntries(Object.entries(at).map(([field, i]) => [field, cells[i] ?? '']));
  // The form's "WhatsApp is the same number".
  if (typed.whatsapp === '') typed.whatsapp = typed.parentPhone;

  const student = {};
  const reasons = [];
  for (const [field, check] of Object.entries(STUDENT_CHECKS)) {
    const value = field === 'level' ? levelFromText(typed.level) : typed[field];
    try {
      student[field] = check(value);
    } catch (err) {
      if (!(err instanceof AppError)) throw err;
      // An empty WhatsApp took the parent phone, so that mistake is said once.
      if (field === 'whatsapp' && (cells[at.whatsapp] ?? '') === '') continue;
      reasons.push(mistakeWords(field, typed[field], err));
    }
  }
  return reasons.length ? { row, name: typed.name.slice(0, 80), reasons } : { row, student };
}

/** Pure: the rows of a sheet -> { good: [{ row, student }], toFix: [{ row, name, reasons }] }. */
export function judgeSheet(rows) {
  const [headings, ...rest] = rows;
  if (!headings) throw new AppError(400, 'NO_STUDENTS', 'This file is empty.', 'file');
  const at = findColumns(headings.cells);
  // A row with something only in a column we don't read (a serial number) is not a student.
  const filled = rest.filter(({ cells }) => Object.values(at).some((i) => (cells[i] ?? '') !== ''));
  if (!filled.length) {
    throw new AppError(400, 'NO_STUDENTS', 'There are no students under the headings.', 'file');
  }
  const judged = filled.map((r) => judgeRow(r, at));
  return { good: judged.filter((r) => r.student), toFix: judged.filter((r) => r.reasons) };
}

/** Reads an uploaded file (base64) and judges its rows. */
async function readImport(file) {
  const { rows, tooManyRows } = await readXlsx(fileBytes(file), { maxRows: MAX_IMPORT_ROWS + 1 });
  if (tooManyRows) {
    throw new AppError(
      400,
      'TOO_MANY_ROWS',
      `Import up to ${MAX_IMPORT_ROWS} students at a time. Split this file and import each part.`,
      'file',
    );
  }
  return judgeSheet(rows);
}

/** Two rows are the same Student when the name and the parent phone match. */
const sameStudentKey = (name, phone) => `${name.toLowerCase().replace(/\s+/g, ' ').trim()}|${phone}`;

function limitRefusal({ adding, free }, audience) {
  const file = `This file adds ${adding} ${adding === 1 ? 'student' : 'students'}`;
  const left =
    free === 0 ? 'no student places left' : `only ${free} student ${free === 1 ? 'place' : 'places'} left`;
  return audience === 'academy'
    ? new AppError(
        409,
        'STUDENT_LIMIT',
        `${file} and you have ${left}. Buy an add-on or change your package, or import fewer students.`,
        null,
        { offers: ['buy_addon', 'change_package'] },
      )
    : new AppError(
        409,
        'STUDENT_LIMIT',
        `${file} and this academy has ${left}. Raise the limit or change package first, or import fewer students.`,
        'academyId',
      );
}

/** Why the academy can't add these Students now, or null. */
function refusalFor({ academy, adding, free }, { audience, now }) {
  try {
    assertCan(academy, 'addStudent', { now, audience });
  } catch (err) {
    return err;
  }
  return adding > free ? limitRefusal({ adding, free }, audience) : null;
}

/**
 * Pure: what an import does, from the judged sheet and what the academy has now.
 * @param {{ good: object[], toFix: object[] }} sheet
 * @param {{ academy: object, used: number, students: object[] }} facts
 * @returns {{ ready, skipped, toFix, places: { used, limit, free }, refusal: AppError|null }}
 */
export function planImport(
  sheet,
  { academy, used, students },
  { audience = 'owner', now = new Date() } = {},
) {
  const saved = new Map(students.map((s) => [sameStudentKey(s.name, s.parent_phone), s]));
  const inFile = new Map();
  const ready = [];
  const skipped = [];
  for (const good of sheet.good) {
    const { name, parentPhone } = good.student;
    const key = sameStudentKey(name, parentPhone);
    const already = saved.get(key);
    if (already) {
      const where = audience === 'academy' ? 'your academy' : 'this academy';
      const archived = already.status === 'archived' ? ', archived' : '';
      skipped.push({ row: good.row, name, reason: `Already in ${where} (${already.roll_no}${archived}).` });
    } else if (inFile.has(key)) {
      skipped.push({ row: good.row, name, reason: `The same student as row ${inFile.get(key)}.` });
    } else {
      inFile.set(key, good.row);
      ready.push(good);
    }
  }
  const limit = academy.student_limit;
  const free = Math.max(0, limit - used);
  return {
    ready,
    skipped,
    toFix: sheet.toFix,
    places: { used, limit, free },
    refusal: refusalFor({ academy, adding: ready.length, free }, { audience, now }),
  };
}

/** What this file would do. Saves nothing. */
export async function checkImport(academyId, file, audience) {
  const sheet = await readImport(file);
  return planImport(sheet, await studentStore.importFacts(academyId), { audience });
}

/**
 * Adds the file's good rows as Students Waiting approval, all in one go, or
 * none of them when they don't fit or the plan has ended.
 * Returns { added: rows, skipped, toFix }.
 */
export async function importStudents(academyId, file, audience) {
  const sheet = await readImport(file);
  let plan;
  const added = await studentStore.addMany(academyId, (facts) => {
    plan = planImport(sheet, facts, { audience });
    if (plan.refusal) throw plan.refusal;
    return plan.ready.map((r) => r.student);
  });
  return { added, skipped: plan.skipped, toFix: plan.toFix };
}

/** The check, as the API sends it. */
export function importCheckOut({ ready, skipped, toFix, places, refusal }) {
  return {
    ready: ready.map(({ row, student }) => ({
      row,
      name: student.name,
      levelName: levelName(student.level),
    })),
    skipped,
    toFix,
    places,
    refusal: refusal && {
      code: refusal.code,
      message: refusal.message,
      offers: refusal.details?.offers ?? [],
    },
  };
}
