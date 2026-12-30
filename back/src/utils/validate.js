// AOS26: small input checks shared by the routes. Each one throws a 400
// AppError that names the form field, so the website can show the message
// under the right box.

import { AppError } from './httpError.js';

/** Text that must be filled in. Trimmed; at most `max` characters. */
export function requiredText(value, field, { label = 'This', max = 120 } = {}) {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new AppError(400, 'REQUIRED', `${label} is required.`, field);
  }
  return maxLength(value.trim(), field, max);
}

/** Text that may be left empty. Empty becomes null. */
export function optionalText(value, field, { max = 500 } = {}) {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') throw new AppError(400, 'INVALID', 'Enter text.', field);
  const text = value.trim();
  return text === '' ? null : maxLength(text, field, max);
}

function maxLength(text, field, max) {
  if (text.length > max) throw new AppError(400, 'TOO_LONG', `Use ${max} characters or fewer.`, field);
  return text;
}

/** A whole number between min and a large maximum. */
export function wholeNumber(value, field, { label = 'This', min = 0 } = {}) {
  if (!Number.isInteger(value) || value < min || value > 1_000_000_000) {
    throw new AppError(400, 'INVALID_NUMBER', `${label} must be a whole number of ${min} or more.`, field);
  }
  return value;
}

/**
 * A 10-digit phone number (any starting digit 0-9). Accepts "98765 43210",
 * "+91 98765-43210" and "09876543210"; stores the 10 digits only, so
 * duplicates are easy to spot.
 */
export function mobileNumber(value, field, { required = true } = {}) {
  if (!required && (value === undefined || value === null || String(value).trim() === '')) return null;
  const digits = String(value ?? '')
    .replace(/[\s()-]/g, '')
    .replace(/^(\+91|91|0)(?=\d{10}$)/, '');
  if (!/^\d{10}$/.test(digits)) {
    throw new AppError(400, 'INVALID_PHONE', 'Enter a 10-digit mobile number.', field);
  }
  return digits;
}

/** An email address, stored in lower case. A light check: the real test is the email arriving. */
export function email(value, field) {
  const text = String(value ?? '')
    .trim()
    .toLowerCase();
  if (text === '') throw new AppError(400, 'REQUIRED', 'Email is required.', field);
  if (text.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text)) {
    throw new AppError(400, 'INVALID_EMAIL', 'Enter an email like name@example.com.', field);
  }
  return text;
}

/** A date typed as YYYY-MM-DD. Returns the same text, checked. */
export function isoDate(value, field, { label = 'Date' } = {}) {
  const text = String(value ?? '');
  const date = new Date(`${text}T00:00:00Z`);
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(text) ||
    Number.isNaN(date.getTime()) ||
    date.toISOString().slice(0, 10) !== text
  ) {
    throw new AppError(400, 'INVALID_DATE', `${label} must be a real date.`, field);
  }
  return text;
}

/** A database id from the address. Anything else is "not found". */
export function idParam(value, what = 'item') {
  const n = Number(value);
  if (!Number.isSafeInteger(n) || n < 1) throw new AppError(404, 'NOT_FOUND', `No such ${what}.`);
  return n;
}
