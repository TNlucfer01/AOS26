// AOS26: the first-payment boxes, used by Add academy and by "Mark as paid".
// The owner takes the money outside the system (cash, UPI, bank) and
// records it here (11 Dec call). Amount starts as price x months and can be
// changed, e.g. for a discount.
import { Alert } from '../../../components/ui/Alert.jsx';
import { Select } from '../../../components/ui/Select.jsx';
import { TextField } from '../../../components/ui/TextField.jsx';
import { formatCount, formatPaise, inputToWhole, paiseToInput } from '../../../lib/money.js';
import { planEndFromToday, todayInIndia } from '../../../lib/dates.js';
import { PLAN_MONTHS, isReady } from '../plan.js';

export function PlanFields({ plan, setPlan, packages, errors }) {
  const ready = packages.filter(isReady);
  const pkg = ready.find((p) => String(p.id) === plan.packageId);
  const months = inputToWhole(plan.months) ?? 1;

  // Changing package or length fills the amount in again, unless the owner
  // has typed their own amount.
  function change(key, value) {
    const next = { ...plan, [key]: value };
    if (key === 'amount') next.amountTouched = true;
    if ((key === 'packageId' || key === 'months') && !plan.amountTouched) {
      const p = ready.find((x) => String(x.id) === next.packageId);
      next.amount = p ? paiseToInput(p.pricePerMonthPaise * Number(next.months)) : '';
    }
    setPlan(next);
  }
  const set = (key) => (e) => change(key, e.target.value);

  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Select
        label="Package"
        value={plan.packageId}
        onChange={set('packageId')}
        error={errors.packageId}
        options={ready.map((p) => ({
          value: String(p.id),
          label: `${p.name} · ${formatPaise(p.pricePerMonthPaise)} a month`,
        }))}
      />
      <Select
        label="Plan length"
        value={plan.months}
        onChange={set('months')}
        error={errors.months}
        options={PLAN_MONTHS.map((m) => ({ value: String(m), label: m === 1 ? '1 month' : `${m} months` }))}
      />
      {pkg && (
        <div className="sm:col-span-2">
          <Alert tone="info" title={`Ends on ${planEndFromToday(months)}`}>
            {pkg.name} gives {formatCount(pkg.studentLimit)} students and{' '}
            {formatCount(pkg.creditsPerMonth * months)} credits, all added at the start of the plan.
          </Alert>
        </div>
      )}
      <TextField
        label="Amount received (₹)"
        inputMode="decimal"
        value={plan.amount}
        onChange={set('amount')}
        error={errors.amountPaise}
        hint={pkg ? `Price for this plan: ${formatPaise(pkg.pricePerMonthPaise * months)}` : undefined}
      />
      <TextField
        label="Date paid"
        type="date"
        max={todayInIndia()}
        value={plan.paidOn}
        onChange={set('paidOn')}
        error={errors.paidOn}
      />
      <TextField
        label="Reference (optional)"
        value={plan.reference}
        onChange={set('reference')}
        error={errors.reference}
        hint="UPI or bank reference, or cash receipt number."
        maxLength={100}
      />
      <TextField
        label="Note (optional)"
        value={plan.note}
        onChange={set('note')}
        error={errors.note}
        maxLength={300}
      />
    </div>
  );
}
