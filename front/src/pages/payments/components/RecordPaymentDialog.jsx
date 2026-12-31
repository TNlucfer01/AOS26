// AOS26: D-25 "Record payment" on the Payments page. For money that came in
// by hand (cash, UPI, bank transfer, cheque): pick the academy, then what it
// paid for (a waiting renewal / package change / add-on, or a new add-on),
// then how it was paid. Saving marks it paid and adds what it bought.
import { useState } from 'react';
import { FormDialog } from '../../../components/FormDialog.jsx';
import { GstPriceBreakdown } from '../../../components/GstPriceBreakdown.jsx';
import { Select } from '../../../components/ui/Select.jsx';
import { PaidFields } from '../../../components/PaidFields.jsx';
import { useApi } from '../../../lib/useApi.js';
import { usePurchase } from '../../../lib/usePurchase.js';
import { paysForChoices } from './paysFor.js';

export function RecordPaymentDialog({ academies, onClose, onDone }) {
  const [academyId, setAcademyId] = useState('');
  const [forWhat, setForWhat] = useState('');

  // What this academy could be paying for: its waiting payments, or an add-on.
  const payments = useApi(academyId ? `/api/owner/academies/${academyId}/payments` : null);
  const packages = useApi('/api/owner/packages');
  const loadError = payments.error || packages.error;
  const buyAddon = academies.find((a) => String(a.id) === academyId)?.actions.buyAddon;
  const choices =
    payments.data &&
    packages.data &&
    paysForChoices({ payments: payments.data.payments, addons: packages.data.addons, buyAddon });

  // A new add-on is priced by the server's Quote; a waiting payment already has its amounts.
  const [kind, pickedId] = forWhat.split(':');
  const {
    quote: addonQuote,
    quoteError,
    errors,
    problem,
    saving,
    buy,
    payment,
  } = usePurchase(
    kind === 'addon' && academyId ? { purchase: 'addon', academyId, addonId: pickedId } : null,
    onDone,
  );
  const waiting = kind === 'payment' ? choices?.find((c) => c.value === forWhat) : null;
  const shownPrice =
    kind === 'addon'
      ? addonQuote && {
          basePaise: addonQuote.baseAmountPaise,
          gstPaise: addonQuote.gstPaise,
          totalPaise: addonQuote.amountPaise,
        }
      : waiting;

  function save() {
    const missing = {};
    if (!academyId) missing.academyId = 'Choose an academy.';
    if (!forWhat) missing.for = 'Choose what it pays for.';
    const bought = kind === 'payment' ? { paymentId: Number(pickedId) } : { addonId: Number(pickedId) };
    buy(
      '/api/owner/payments',
      { academyId: Number(academyId), ...bought },
      { missing, recordsPayment: true }, // there is only a Quote for an add-on
    );
  }

  return (
    <FormDialog
      title="Record payment"
      onClose={onClose}
      label="Record payment"
      saving={saving}
      disabled={kind === 'addon' && !addonQuote}
      problem={problem || loadError || quoteError}
      onSubmit={save}
    >
      <Select
        label="Academy"
        value={academyId}
        onChange={(e) => {
          setAcademyId(e.target.value);
          setForWhat('');
        }}
        error={errors.academyId}
        options={[
          { value: '', label: 'Choose…' },
          ...academies
            .filter((a) => !a.actions.recordFirstPayment.ok) // that one is on its own page
            .map((a) => ({ value: String(a.id), label: a.name })),
        ]}
      />
      {academyId && !choices && !loadError && <p role="status">Loading…</p>}
      {choices && (
        <Select
          label="Pays for"
          value={forWhat}
          onChange={(e) => setForWhat(e.target.value)}
          error={errors.for}
          options={choices}
          hint={buyAddon.reason}
        />
      )}
      {shownPrice && shownPrice.totalPaise !== null && shownPrice.totalPaise !== undefined && (
        <GstPriceBreakdown
          totalPaise={shownPrice.totalPaise}
          basePaise={shownPrice.basePaise}
          gstPaise={shownPrice.gstPaise}
        />
      )}
      <p className="text-xs text-secondary">
        To renew or change package, start it on the academy’s page first. It then shows here as Waiting.
      </p>
      <PaidFields paid={payment.paid} setPaid={payment.setPaid} errors={errors} />
    </FormDialog>
  );
}
