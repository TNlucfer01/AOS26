// AOS26: what a Student's details must look like. One home for the Add and
// Edit forms (owner website and Academy app) and the Student import (#217), so
// a row in a file passes or fails exactly as the form would.
//
// Every field is required (owner's rule, 12 Dec): nothing is optional.

import { AppError } from '../utils/httpError.js';
import { email, mobileNumber, requiredText } from '../utils/validate.js';
import { isLevel } from './question.rules.js';

// A person's name: English letters, spaces, dots, apostrophes and hyphens only
// (so "R. K. Priya" and "D'Souza" are fine, "Priya123" is not). English only,
// because the student's password starts with letters of the name (D-89).
function personName(value, field, label) {
  const text = requiredText(value, field, { label, max: 80 });
  if (!/^[A-Za-z][A-Za-z .'-]*$/.test(text)) {
    throw new AppError(
      400,
      'INVALID_NAME',
      `${label} can only have English letters, spaces and . ' -`,
      field,
    );
  }
  return text;
}

function levelInput(value) {
  if (!isLevel(value)) throw new AppError(400, 'REQUIRED', 'Choose a level.', 'level');
  return value;
}

/** Each detail's check: gives the value to save, or throws a 400 that names the field. */
export const STUDENT_CHECKS = {
  name: (v) => personName(v, 'name', "Student's name"),
  fatherName: (v) => personName(v, 'fatherName', "Father's name"),
  motherName: (v) => personName(v, 'motherName', "Mother's name"),
  parentPhone: (v) => mobileNumber(v, 'parentPhone'),
  whatsapp: (v) => mobileNumber(v, 'whatsapp'),
  email: (v) => email(v, 'email'),
  level: levelInput,
};

/** The details of one new Student from a form. Throws at the first one that is wrong. */
export function studentInput(b = {}) {
  return Object.fromEntries(Object.entries(STUDENT_CHECKS).map(([field, check]) => [field, check(b[field])]));
}

/** The details an edit saves: all but the Level, which only a Level move changes. */
export function studentEditInput(b = {}) {
  const { level: _level, ...checks } = STUDENT_CHECKS;
  return Object.fromEntries(Object.entries(checks).map(([field, check]) => [field, check(b[field])]));
}

/**
 * The Owner's correction of a Level, or null when the edit has none. `from` is
 * the Level the form showed: the correction is refused if it changed since.
 * A website page from before this sends no `fromLevel`, and isn't checked.
 */
export function levelCorrectionInput(b = {}) {
  if (b.level === undefined) return null;
  return { to: levelInput(b.level), from: b.fromLevel === undefined ? null : levelInput(b.fromLevel) };
}
