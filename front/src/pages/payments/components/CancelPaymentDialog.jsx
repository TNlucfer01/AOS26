// AOS26: "Cancel payment" for a waiting payment (ADR AOS26-0002). The API
// cancels its Razorpay link first, so it can't be paid online after this.
// If Razorpay refuses (the link may have been paid a moment ago), nothing
// changes and the owner is told to check Razorpay.
import { useState } from 'react';
import { Dialog } from '../../../components/ui/Dialog.jsx';
import { Button } from '../../../components/ui/Button.jsx';
import { Alert } from '../../../components/ui/Alert.jsx';
import { formatPaise } from '../../../lib/money.js';
import { api } from '../../../api/client.js';

export function CancelPaymentDialog({ payment, onClose, onDone }) {
  const [problem, setProblem] = useState(null);
  const [saving, setSaving] = useState(false);

  async function cancel() {
    setSaving(true);
    setProblem(null);
    try {
      const d = await api(`/api/owner/payments/${payment.id}/cancel`, { method: 'POST' });
      onDone(d.payment);
    } catch (err) {
      setProblem(err.message);
      setSaving(false);
    }
  }

  return (
    <Dialog
      open
      title="Cancel payment?"
      onClose={onClose}
      actions={
        <>
          <Button variant="secondary" onClick={onClose}>
            Keep it
          </Button>
          <Button variant="danger-solid" busy={saving} busyLabel="Cancelling…" onClick={cancel}>
            Cancel payment
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {problem && <Alert tone="danger" title={problem} />}
        <p>
          <span className="font-semibold text-primary">{payment.academyName}</span> · {payment.description} ·{' '}
          <span className="tabular-nums">{formatPaise(payment.amountPaise)}</span>
        </p>
        <p className="text-sm text-secondary">
          {payment.razorpayLinkUrl ? 'Its Razorpay link stops working, so the academy can’t pay it. ' : ''}
          Nothing is added to the academy. This can’t be undone.
        </p>
      </div>
    </Dialog>
  );
}
