// AOS26: the question types, in the order of the Question bank's tabs.
// Addition is in columns, so a minus number subtracts.
export const TYPE_OPTIONS = [
  { value: 'add_sub', label: 'Addition (column)' },
  { value: 'multiply', label: 'Multiply' },
  { value: 'divide', label: 'Divide' },
];

const SIGNS = { multiply: ' × ', divide: ' ÷ ' };

/** A question on one line: "12 − 5 + 3" or "12 × 4". */
export function questionText({ type, numbers }) {
  if (SIGNS[type]) return numbers.join(SIGNS[type]);
  return numbers
    .map((n, i) => (i === 0 ? String(n) : `${n < 0 ? '−' : '+'} ${Math.abs(n)}`))
    .join(' ')
    .replace(/^-/, '−');
}
