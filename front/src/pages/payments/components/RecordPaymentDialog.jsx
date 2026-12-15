// AOS26: D-25 "Record payment" on the Payments page. For money that came in
// by hand (cash, UPI, bank transfer, cheque): pick the academy, then what it
// paid for (a waiting renewal / package change / add-on, or a new add-on),
// then how it was paid. Saving marks it paid and adds what it bought.
import { useEffect, useState } from 'react';
import { Dialog } from '../../../components/ui/Dialog.jsx';
import { GstPriceBreakdown } from '../../../components/GstPriceBreakdown.jsx';
import { Button } from '../../../components/ui/Button.jsx';
import { Alert } from '../../../components/ui/Alert.jsx';
import { Select } from '../../../components/ui/Select.jsx';
import { PaidFields } from '../../../components/PaidFields.jsx';
import { emptyPaid, paidToBody } from '../../../lib/paid.js';
import { api } from '../../../api/client.js';
import { useFormSubmit } from '../../../lib/useFormSubmit.js';
import { isPriceChanged, useQuote } from '../../../lib/quote.js';
import { formatPaise } from '../../../lib/money.js';

export function RecordPaymentDialog({ academies, onClose, onDone }) {
  const { errors, setErrors, problem, setProblem, saving, submit } = useFormSubmit({
    mapField: (field) => (field === 'expectedAmountPaise' ? null : field),
  });
  const [academyId, setAcademyId] = useState('');
  const [choices, setChoices] = useState(null); // [{ value, label, basePaise?, gstPaise?, totalPaise? }]
  const [forWhat, setForWhat] = useState('');
  const [paid, setPaid] = useState(emptyPaid);

  // What this academy could be paying for: its waiting payments, or an add-on.
  useEffect(() => {
    if (!academyId) return undefined;
    let current = true;
    Promise.all([api(`/api/owner/academies/${academyId}/payments`), api('/api/owner/packages')])
      .then(([p, k]) => {
        if (!current) return;
        setChoices([
          { value: '', label: 'Choose…' },
          ...p.payments
            .filter((x) => x.status === 'pending')
            .map((x) => ({
              value: `payment:${x.id}`,
              label: `Waiting: ${x.description} · ${formatPaise(x.amountPaise)}`,
              basePaise: x.baseAmountPaise,
              gstPaise: x.gstPaise,
              totalPaise: x.amountPaise,
            })),
          ...k.addons
            .filter((a) => a.isOffered)
            .map((a) => ({
              value: `addon:${a.id}`,
              label: `New add-on: ${a.name} · ${formatPaise(a.priceWithGstPaise)} (incl. 18% GST)`,
            })),
        ]);
      })
      .catch((err) => current && setProblem(err.message));
    return () => {
      current = false;
    };
  }, [academyId, setProblem]);

  // A new add-on is priced by the server's Quote; a waiting payment already has its amounts.
  const [kind, pickedId] = forWhat.split(':');
  const {
    quote: addonQuote,
    error: quoteError,
    reload,
  } = useQuote(kind === 'addon' && academyId ? { purchase: 'addon', academyId, addonId: pickedId } : null);
  const waiting = kind === 'payment' ? choices?.find((c) => c.value === forWhat) : null;
  const shownPrice =
    kind === 'addon'
      ? addonQuote && {
          basePaise: addonQuote.baseAmountPaise,
          gstPaise: addonQuote.gstPaise,
          totalPaise: addonQuote.amountPaise,
        }
      : waiting;

  async function save(e) {
    e.preventDefault();
    const [paidBody, found] = paidToBody(paid);
    if (!academyId) found.academyId = 'Choose an academy.';
    if (!forWhat) found.for = 'Choose what it pays for.';
    setErrors(found);
    if (Object.keys(found).length) return;
    const body = { academyId: Number(academyId), ...paidBody };
    if (kind === 'payment') body.paymentId = Number(pickedId);
    else {
      body.addonId = Number(pickedId);
      body.expectedAmountPaise = addonQuote?.amountPaise;
    }
    const { error } = await submit(async () => {
      await api('/api/owner/payments', { method: 'POST', body });
      onDone();
    });
    if (isPriceChanged(error)) reload();
  }

  return (
    <Dialog
      open
      title="Record payment"
      onClose={onClose}
      actions={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="submit"
            form="record-payment"
            busy={saving}
            disabled={kind === 'addon' && !addonQuote}
          >
            Record payment
          </Button>
        </>
      }
    >
      <form id="record-payment" onSubmit={save} noValidate className="flex flex-col gap-4">
        {(problem || quoteError) && <Alert tone="danger" title={problem || quoteError} />}
        <Select
          label="Academy"
          value={academyId}
          onChange={(e) => {
            setAcademyId(e.target.value);
            setForWhat('');
            setChoices(null);
          }}
          error={errors.academyId}
          options={[
            { value: '', label: 'Choose…' },
            ...academies
              .filter((a) => a.status !== 'pending_payment')
              .map((a) => ({ value: String(a.id), label: a.name })),
          ]}
        />
        {academyId && !choices && <p role="status">Loading…</p>}
        {choices && (
          <Select
            label="Pays for"
            value={forWhat}
            onChange={(e) => setForWhat(e.target.value)}
            error={errors.for}
            options={choices}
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
        <PaidFields paid={paid} setPaid={setPaid} errors={errors} />
      </form>
    </Dialog>
  );
}
