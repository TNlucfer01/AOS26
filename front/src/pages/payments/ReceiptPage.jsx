// AOS26: printable receipt for one paid payment (D-26 "Print receipt").
// Opens in its own tab without the sidebar, so it prints on one clean page.
// The "Print" button calls the browser's print window, where the owner can
// also choose "Save as PDF" to email it to the academy.
// Why no PDF library: the browser already prints and saves PDFs well, and
// it keeps the API free of extra packages.
import { useParams } from 'react-router';
import { Button } from '../../components/ui/Button.jsx';
import { Loading, LoadFailed } from '../../components/LoadState.jsx';
import { LogoEmblem } from '../../components/Logo.jsx';
import { useApi } from '../../lib/useApi.js';
import { formatDate } from '../../lib/dates.js';
import { formatPaise } from '../../lib/money.js';
import { methodText } from '../../lib/paid.js';

function Line({ label, children }) {
  return (
    <div className="grid grid-cols-[160px_1fr] gap-3 border-b border-subtle py-2">
      <dt className="text-secondary">{label}</dt>
      <dd className="text-primary">{children ?? '—'}</dd>
    </div>
  );
}

export function ReceiptPage() {
  const { id } = useParams();
  const { data, error, reload } = useApi(`/api/owner/payments/${id}`);

  if (error) {
    return (
      <main className="mx-auto max-w-2xl p-8">
        <LoadFailed what="the receipt" error={error} onRetry={reload} />
      </main>
    );
  }
  if (!data) {
    return (
      <main className="mx-auto max-w-2xl p-8">
        <Loading what="the receipt" />
      </main>
    );
  }

  const { payment: p, academy, plan } = data;
  if (p.status !== 'paid') {
    return (
      <main className="mx-auto max-w-2xl p-8">
        <h1 className="text-lg font-semibold">No receipt yet</h1>
        <p className="mt-2 text-sm text-secondary">
          A receipt is made once the payment is paid. This one is still{' '}
          {p.status === 'pending' ? 'waiting' : p.status}.
        </p>
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-2xl bg-surface p-8 text-sm text-primary print:p-0">
      <div className="mb-6 flex justify-end print:hidden">
        <Button icon="printer" onClick={() => window.print()}>
          Print
        </Button>
      </div>

      <header className="flex items-start justify-between gap-6 border-b border-input pb-4">
        <div className="flex items-center gap-3">
          <LogoEmblem size={48} />
          <div>
            <p className="font-brand text-lg font-bold">Abacus Online</p>
            <p className="text-secondary">by Markitech</p>
          </div>
        </div>
        <div className="text-right">
          <h1 className="text-xl font-semibold">Receipt</h1>
          <p className="tabular-nums">{p.receiptNo}</p>
          <p className="text-secondary">{formatDate(p.paidAt)}</p>
        </div>
      </header>

      <section className="mt-6">
        <h2 className="mb-1 font-semibold">Received from</h2>
        <p>{academy.name}</p>
        {academy.ownerName && <p>{academy.ownerName}</p>}
        {academy.address && <p className="whitespace-pre-line">{academy.address}</p>}
        <p className="text-secondary">{[academy.phone, academy.email].filter(Boolean).join(' · ')}</p>
      </section>

      <dl className="mt-6">
        <Line label="For">{p.description}</Line>
        {plan && (
          <Line label="Plan">
            {plan.packageName}, {formatDate(plan.startsAt)} to {formatDate(plan.endsAt)}
          </Line>
        )}
        <Line label="Paid by">{methodText(p)}</Line>
        <Line label="Reference">{p.razorpayPaymentId ?? p.reference}</Line>
        {p.baseAmountPaise !== null && p.gstPaise !== null && (
          <>
            <Line label="Subtotal">
              <span className="tabular-nums">{formatPaise(p.baseAmountPaise)}</span>
            </Line>
            <Line label="GST (18%)">
              <span className="tabular-nums">{formatPaise(p.gstPaise)}</span>
            </Line>
          </>
        )}
        <div className="grid grid-cols-[160px_1fr] gap-3 py-3 text-base font-semibold">
          <dt>Amount paid</dt>
          <dd className="tabular-nums">{formatPaise(p.amountPaise)}</dd>
        </div>
      </dl>

      <p className="mt-10 text-xs text-secondary">
        This receipt was made by the Abacus Online admin website. Keep it for your records.
      </p>
    </main>
  );
}
