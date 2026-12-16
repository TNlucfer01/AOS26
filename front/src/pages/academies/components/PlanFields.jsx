// AOS26: the first-payment boxes, used by Add academy and by "Mark as paid".
// The owner takes the money outside the system (cash, UPI, bank) and
// records it here (11 Dec call). Amount starts as the server's Quote and can
// be changed, e.g. for a discount. With byLink, the academy pays through a
// payment link instead (ADR AOS26-0002), so only the package, length and
// amount to pay are asked.
import { useEffect } from 'react';
import { Alert } from '../../../components/ui/Alert.jsx';
import { PaidFields } from '../../../components/PaidFields.jsx';
import { GstPriceBreakdown } from '../../../components/GstPriceBreakdown.jsx';
import { Select } from '../../../components/ui/Select.jsx';
import { TextField } from '../../../components/ui/TextField.jsx';
import { formatCount, formatPaise, inputToWhole, paiseToInput } from '../../../lib/money.js';
import { useQuote } from '../../../lib/quote.js';
import { planEndFromToday } from '../../../lib/dates.js';
import { PLAN_MONTHS, isReady } from '../plan.js';

export function PlanFields({ plan, setPlan, packages, errors, byLink = false }) {
  const ready = packages.filter(isReady);
  const pkg = ready.find((p) => String(p.id) === plan.packageId);
  const months = inputToWhole(plan.months) ?? 1;
  const { quote, error: quoteError } = useQuote(
    pkg ? { purchase: 'first_plan', packageId: pkg.id, months } : null,
  );

  // The amount is filled in from the Quote, unless the owner has typed
  // their own amount.
  useEffect(() => {
    if (!quote) return;
    const amount = paiseToInput(quote.amountPaise);
    setPlan((p) => (p.amountTouched || p.amount === amount ? p : { ...p, amount }));
  }, [quote, setPlan]);

  // Changing package or length empties an amount that was filled in, so an
  // old price is never sent; the new Quote fills it again.
  function change(key, value) {
    const next = { ...plan, [key]: value };
    if (key === 'amount') next.amountTouched = true;
    if ((key === 'packageId' || key === 'months') && !plan.amountTouched) next.amount = '';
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
          label: `${p.name} · ${formatPaise(p.priceWithGstPerMonthPaise)} a month incl. GST`,
        }))}
      />
      <Select
        label="Plan length"
        value={plan.months}
        onChange={set('months')}
        error={errors.months}
        options={PLAN_MONTHS.map((m) => ({ value: String(m), label: m === 1 ? '1 month' : `${m} months` }))}
      />
      {pkg && quote && (
        <div className="sm:col-span-2">
          <Alert tone="info" title={`Ends on ${planEndFromToday(months)}`}>
            {pkg.name} gives {formatCount(quote.studentLimit)} students and {formatCount(quote.credits)}{' '}
            credits, all added at the start of the plan.
          </Alert>
        </div>
      )}
      {quoteError && (
        <div className="sm:col-span-2">
          <Alert tone="danger" title={quoteError} />
        </div>
      )}
      <TextField
        label={byLink ? 'Amount to pay (₹)' : 'Amount received (₹)'}
        inputMode="decimal"
        value={plan.amount}
        onChange={set('amount')}
        error={errors.amountPaise}
        hint={
          pkg && quote ? (
            <GstPriceBreakdown
              totalPaise={quote.amountPaise}
              basePaise={quote.baseAmountPaise}
              gstPaise={quote.gstPaise}
            />
          ) : undefined
        }
      />
      {!byLink && (
        <>
          <TextField
            label="Note (optional)"
            value={plan.note}
            onChange={set('note')}
            error={errors.note}
            maxLength={300}
          />
          <div className="sm:col-span-2">
            <PaidFields paid={plan} setPaid={setPlan} errors={errors} />
          </div>
        </>
      )}
    </div>
  );
}
