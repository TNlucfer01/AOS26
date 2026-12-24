// AOS26: "Cancel payment" for a waiting payment (ADR AOS26-0002). The API
// cancels its Razorpay link first, so it can't be paid online after this.
// If Razorpay refuses (the link may have been paid a moment ago), nothing
// changes and the owner is told to check Razorpay.
import { ConfirmDialog } from '../../../components/FormDialog.jsx';
import { formatPaise } from '../../../lib/money.js';
import { api } from '../../../api/client.js';

export function CancelPaymentDialog({ payment, onClose, onDone }) {
  return (
    <ConfirmDialog
      title="Cancel payment?"
      label="Cancel payment"
      busyLabel="Cancelling…"
      cancelLabel="Keep it"
      danger
      send={() => api(`/api/owner/payments/${payment.id}/cancel`, { method: 'POST' })}
      onDone={(d) => onDone(d.payment)}
      onClose={onClose}
    >
      <p>
        <span className="font-semibold text-primary">{payment.academyName}</span> · {payment.description} ·{' '}
        <span className="tabular-nums">{formatPaise(payment.amountPaise)}</span>
      </p>
      <p>
        {payment.razorpayLinkUrl ? 'Its Razorpay link stops working, so the academy can’t pay it. ' : ''}
        Nothing is added to the academy. This can’t be undone.
      </p>
    </ConfirmDialog>
  );
}
