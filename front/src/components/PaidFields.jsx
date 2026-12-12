// AOS26: how a payment came in, when it is marked paid by hand (Figma D-24,
// D-25): date paid, how it was paid, and a reference or note.
import { TextField } from './ui/TextField.jsx';
import { Select } from './ui/Select.jsx';
import { todayInIndia } from '../lib/dates.js';
import { PAID_BY_OPTIONS } from '../lib/paid.js';

export function PaidFields({ paid, setPaid, errors = {} }) {
  const set = (key) => (e) => setPaid({ ...paid, [key]: e.target.value });
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <TextField
        label="Paid on"
        type="date"
        value={paid.paidOn}
        max={todayInIndia()}
        onChange={set('paidOn')}
        error={errors.paidOn}
      />
      <Select
        label="Paid by"
        value={paid.paidBy}
        onChange={set('paidBy')}
        options={PAID_BY_OPTIONS}
        error={errors.paidBy}
      />
      <TextField
        label="Reference or note (optional)"
        className="sm:col-span-2"
        value={paid.reference}
        onChange={set('reference')}
        error={errors.reference}
        maxLength={100}
        placeholder="UPI ref, cheque no., …"
      />
    </div>
  );
}
