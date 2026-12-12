// AOS26: D-24 "Mark as paid" for a waiting payment (renewal, change of
// package or add-on). Saving adds what it paid for to the academy at once.
// If a Razorpay link was made for it, the API cancels the link first, so
// the academy can't pay twice.
import { useState } from 'react';
import { Dialog } from '../../../components/ui/Dialog.jsx';
import { Button } from '../../../components/ui/Button.jsx';
import { Alert } from '../../../components/ui/Alert.jsx';
import { PaidFields } from '../../../components/PaidFields.jsx';
import { emptyPaid, paidToBody } from '../../../lib/paid.js';
import { api } from '../../../api/client.js';
import { formatPaise } from '../../../lib/money.js';

const FORM_ID = 'mark-payment-paid';

export function MarkPaymentPaidDialog({ payment, onClose, onDone }) {
  const [paid, setPaid] = useState(emptyPaid);
  const [errors, setErrors] = useState({});
  const [problem, setProblem] = useState(null);
  const [saving, setSaving] = useState(false);

  async function save(e) {
    e.preventDefault();
    const [body, found] = paidToBody(paid);
    setErrors(found);
    if (Object.keys(found).length) return;
    setSaving(true);
    setProblem(null);
    try {
      const result = await api(`/api/owner/payments/${payment.id}/mark-paid`, { method: 'POST', body });
      onDone(result.payment);
    } catch (err) {
      if (err.field) setErrors({ [err.field]: err.message });
      else setProblem(err.message);
      setSaving(false);
    }
  }

  return (
    <Dialog
      open
      title="Mark as paid"
      onClose={onClose}
      actions={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form={FORM_ID} busy={saving}>
            Mark as paid
          </Button>
        </>
      }
    >
      <form id={FORM_ID} onSubmit={save} noValidate className="flex flex-col gap-4">
        {problem && <Alert tone="danger" title={problem} />}
        <div>
          <p>
            <span className="font-semibold text-primary">{payment.academyName}</span> · {payment.description} ·{' '}
            <span className="font-semibold text-primary tabular-nums">{formatPaise(payment.amountPaise)}</span>
          </p>
          {payment.baseAmountPaise !== null && payment.gstPaise !== null && (
            <p className="mt-1 text-xs text-secondary tabular-nums">
              Base: {formatPaise(payment.baseAmountPaise)} + 18% GST ({formatPaise(payment.gstPaise)})
            </p>
          )}
        </div>
        {payment.razorpayLinkUrl && (
          <Alert tone="info" title="The Razorpay link for this payment will be cancelled." />
        )}
        <PaidFields paid={paid} setPaid={setPaid} errors={errors} />
      </form>
    </Dialog>
  );
}
