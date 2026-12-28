// AOS26: small client-side form checks matching the API's rules.

/**
 * What a phone box keeps of what was typed or pasted: digits only, without
 * +91, 91 or 0 in front of a 10-digit number. A longer number is kept as it
 * is, so checkPhone says it is wrong; cutting it would save another number.
 */
export function phoneBox(value) {
  return value.replace(/\D/g, '').replace(/^(91|0)(?=\d{10}$)/, '');
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** An email that is there and looks like one. Writes its message into `found[key]`. */
export function checkEmail(found, key, value) {
  const text = String(value ?? '').trim();
  if (!text) found[key] = 'Enter an email.';
  else if (!EMAIL.test(text)) found[key] = 'Enter an email like name@example.com.';
}

/**
 * Validates a 10-digit phone number (any starting digit 0-9).
 * Accepts spaces, dashes, parentheses, and a leading +91/91/0 before 10 digits.
 * Writes an error message into `found[key]` if invalid.
 */
export function checkPhone(found, key, value, { required = true } = {}) {
  const raw = String(value ?? '').trim();
  if (!raw) {
    if (required) found[key] = 'Enter a 10-digit mobile number.';
    return;
  }
  const digits = raw.replace(/[\s()-]/g, '').replace(/^(\+91|91|0)(?=\d{10}$)/, '');
  if (!/^\d{10}$/.test(digits)) {
    found[key] = 'Enter a 10-digit mobile number.';
  }
}
