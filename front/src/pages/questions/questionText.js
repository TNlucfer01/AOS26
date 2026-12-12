// AOS26: how a question reads on screen. Addition is in columns, so a minus
// number subtracts: [12, 5, -3] reads "12 + 5 − 3".
export const TYPE_OPTIONS = [
  { value: 'add_sub', label: 'Addition (column)' },
  { value: 'multiply', label: 'Multiply' },
  { value: 'divide', label: 'Divide' },
];
export const TYPE_WORDS = Object.fromEntries(TYPE_OPTIONS.map((o) => [o.value, o.label]));

export function questionText(q) {
  if (q.type === 'multiply') return `${q.numbers[0]} × ${q.numbers[1]}`;
  if (q.type === 'divide') return `${q.numbers[0]} ÷ ${q.numbers[1]}`;
  return q.numbers.map((n, i) => (i === 0 ? String(n) : n < 0 ? `− ${-n}` : `+ ${n}`)).join(' ');
}
