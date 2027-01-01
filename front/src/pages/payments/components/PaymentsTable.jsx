// AOS26: the payments table (Figma S-09), used on the Payments page, on
// an academy's Payments tab and on the Dashboard. Every row has "Details" (D-26: payment details
// and receipt). A waiting payment also has "Mark as paid", "Razorpay link"
// and, unless it is a competition fee, "Cancel payment".
import { Link } from 'react-router';
import { Table } from '../../../components/ui/Table.jsx';
import { Button } from '../../../components/ui/Button.jsx';
import { ActionButton } from '../../../components/ActionButton.jsx';
import { formatDate } from '../../../lib/dates.js';
import { formatPaise } from '../../../lib/money.js';
import { PaymentStatusBadge } from './PaymentBadges.jsx';
import { methodText } from '../../../lib/paid.js';
import { paymentActions } from './paymentActions.js';

const BUTTONS = {
  markPaid: { label: 'Mark as paid', spoken: (what) => `Mark ${what} as paid`, variant: 'secondary' },
  link: { label: 'Razorpay link', spoken: (what) => `Razorpay link for ${what}`, icon: 'link' },
  cancel: { label: 'Cancel payment', spoken: (what) => `Cancel payment ${what}` },
  details: { label: 'Details', spoken: (what) => `Details of ${what}` },
};

export function PaymentsTable({
  payments,
  showAcademy = true,
  onAction, // (kind, payment) => …, from usePaymentActions
  empty,
  sort,
  onSortChange,
  server,
  loading,
}) {
  const columns = [
    {
      key: 'date',
      header: 'Date',
      sortValue: (r) => r.paidAt ?? r.createdAt,
      render: (p) => <span className="tabular-nums">{formatDate(p.paidAt ?? p.createdAt)}</span>,
    },
    ...(showAcademy
      ? [
          {
            key: 'academy',
            header: 'Academy',
            sortValue: (r) => r.academyName,
            render: (p) => (
              <Link
                to={`/academies/${p.academyId}?tab=payments`}
                className="font-semibold text-brand hover:underline"
              >
                {p.academyName}
              </Link>
            ),
          },
        ]
      : []),
    { key: 'purpose', header: 'Purpose', sortValue: (r) => r.description, render: (p) => p.description },
    {
      key: 'amount',
      header: 'Amount',
      sortValue: (r) => r.amountPaise,
      align: 'right',
      render: (p) => <span className="tabular-nums">{formatPaise(p.amountPaise)}</span>,
    },
    {
      key: 'method',
      header: 'Method',
      sortValue: (r) => (r.status === 'pending' ? null : methodText(r)),
      render: (p) => (p.status === 'pending' ? '—' : methodText(p)),
    },
    {
      key: 'status',
      header: 'Status',
      sortValue: (r) => r.status,
      render: (p) => (
        <span className="flex flex-col items-start gap-1">
          <PaymentStatusBadge status={p.status} cancelled={p.cancelled} needsLook={p.needsLook} />
          {p.needsLook && <span className="text-xs text-secondary">{p.needsLook}</span>}
        </span>
      ),
    },
    {
      key: 'reference',
      header: 'Reference',
      sortValue: (r) => r.razorpayPaymentId ?? r.reference ?? r.note,
      render: (p) => (
        <span className="text-secondary">{p.razorpayPaymentId ?? p.reference ?? p.note ?? '—'}</span>
      ),
    },
    {
      key: 'actions',
      header: <span className="sr-only">Actions</span>,
      align: 'right',
      render: (p) => (
        <div className="flex flex-wrap justify-end gap-1">
          {paymentActions(p).map((kind) => {
            const { label, spoken, ...look } = BUTTONS[kind];
            const button = {
              variant: 'tertiary',
              ...look,
              onClick: () => onAction(kind, p),
              'aria-label': spoken(p.description),
              children: label,
            };
            return kind === 'details' ? (
              <Button key={kind} {...button} />
            ) : (
              <ActionButton key={kind} action={p.actions[kind]} showReason={false} {...button} />
            );
          })}
        </div>
      ),
    },
  ];
  return (
    <Table
      caption="Payments"
      columns={columns}
      rows={payments}
      empty={empty}
      sort={sort}
      onSortChange={onSortChange}
      server={server}
      loading={loading}
    />
  );
}
