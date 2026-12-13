// AOS26: payment details (Figma D-26). Opened with "Details" on any row of
// the payments table. Shows everything about one payment: who paid, how,
// who recorded it, what plan and credits it gave. A paid payment has a
// receipt number and a "Print receipt" button that opens the receipt page.
import { Link } from 'react-router';
import { Dialog } from '../../../components/ui/Dialog.jsx';
import { Button } from '../../../components/ui/Button.jsx';
import { Loading, LoadFailed } from '../../../components/LoadState.jsx';
import { useApi } from '../../../lib/useApi.js';
import { formatDate, formatDateTime } from '../../../lib/dates.js';
import { formatCount, formatPaise } from '../../../lib/money.js';
import { methodText } from '../../../lib/paid.js';
import { PaymentStatusBadge } from './PaymentBadges.jsx';

// One "label: value" line. Values that aren't known show a dash.
function Row({ label, children }) {
  return (
    <div className="grid grid-cols-[140px_1fr] gap-3 py-1.5">
      <dt className="text-secondary">{label}</dt>
      <dd className="text-primary">{children ?? '—'}</dd>
    </div>
  );
}

export function PaymentDetailDialog({ paymentId, onClose }) {
  const { data, error, reload } = useApi(`/api/owner/payments/${paymentId}`);
  const p = data?.payment;
  const paid = p?.status === 'paid';

  return (
    <Dialog
      open
      title="Payment details"
      onClose={onClose}
      actions={
        <>
          <Button variant="secondary" onClick={onClose}>
            Close
          </Button>
          {paid && (
            <Link
              to={`/payments/${paymentId}/receipt`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex h-10 items-center justify-center gap-2 rounded-md bg-brand px-4 text-sm font-semibold whitespace-nowrap text-on-brand hover:bg-brand-hover"
            >
              Print receipt
            </Link>
          )}
        </>
      }
    >
      {error && <LoadFailed what="the payment" error={error} onRetry={reload} />}
      {!data && !error && <Loading what="the payment" />}
      {p && (
        <dl className="text-sm">
          <Row label="Academy">
            <Link
              to={`/academies/${data.academy.id}?tab=payments`}
              className="font-semibold text-brand hover:underline"
            >
              {data.academy.name}
            </Link>
          </Row>
          <Row label="Purpose">{p.description}</Row>
          {p.baseAmountPaise !== null && p.gstPaise !== null ? (
            <>
              <Row label="Subtotal">
                <span className="tabular-nums">{formatPaise(p.baseAmountPaise)}</span>
              </Row>
              <Row label="GST (18%)">
                <span className="tabular-nums">{formatPaise(p.gstPaise)}</span>
              </Row>
              <Row label="Total amount">
                <span className="font-semibold tabular-nums">{formatPaise(p.amountPaise)}</span>
              </Row>
            </>
          ) : (
            <Row label="Amount">
              <span className="font-semibold tabular-nums">{formatPaise(p.amountPaise)}</span>
            </Row>
          )}
          <Row label="Status">
            <PaymentStatusBadge status={p.status} />
          </Row>
          {p.status !== 'pending' && <Row label="Paid by">{methodText(p)}</Row>}
          {paid && <Row label="Paid on">{formatDate(p.paidAt)}</Row>}
          <Row label="Reference">{p.razorpayPaymentId ?? p.reference}</Row>
          {p.note && <Row label="Note">{p.note}</Row>}
          {p.method === 'manual' && paid && <Row label="Recorded by">{p.recordedBy}</Row>}
          <Row label="Created">{formatDateTime(p.createdAt)}</Row>
          {data.plan && (
            <Row label="Plan given">
              {data.plan.packageName}, {formatDate(data.plan.startsAt)} to {formatDate(data.plan.endsAt)}
            </Row>
          )}
          {data.creditsAdded > 0 && <Row label="Credits added">{formatCount(data.creditsAdded)}</Row>}
          {paid && <Row label="Receipt no.">{p.receiptNo}</Row>}
          {p.proofImage && (
            <Row label="Proof">
              <a href={p.proofImage} target="_blank" rel="noreferrer">
                <img
                  src={p.proofImage}
                  alt="Payment proof"
                  className="max-h-48 rounded-md border border-subtle"
                />
              </a>
            </Row>
          )}
        </dl>
      )}
    </Dialog>
  );
}
