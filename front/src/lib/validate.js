// AOS26: small client-side form checks matching the API's rules.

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
