// AOS26: the payments table (Figma S-09), used on the Payments page and on
// an academy's Payments tab. Every row has "Details" (D-26: payment details
// and receipt). A waiting payment also has "Mark as paid", "Razorpay link"
// and, unless it is a competition fee, "Cancel payment".
import { Link } from 'react-router';
import { Table } from '../../../components/ui/Table.jsx';
import { Button } from '../../../components/ui/Button.jsx';
import { formatDate } from '../../../lib/dates.js';
import { formatPaise } from '../../../lib/money.js';
import { PaymentStatusBadge } from './PaymentBadges.jsx';
import { methodText } from '../../../lib/paid.js';

export function PaymentsTable({
  payments,
  showAcademy = true,
  onMarkPaid,
  onLink,
  onCancel,
  onDetails,
  empty,
  sort,
  onSortChange,
  server,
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
      render: (p) => <PaymentStatusBadge status={p.status} cancelled={p.cancelled} />,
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
        <div className="flex justify-end gap-1">
          {p.status === 'pending' && (
            <>
              <Button
                variant="secondary"
                onClick={() => onMarkPaid(p)}
                aria-label={`Mark ${p.description} as paid`}
              >
                Mark as paid
              </Button>
              <Button variant="tertiary" icon="link" onClick={() => onLink(p)} aria-label="Razorpay link">
                Razorpay link
              </Button>
              {onCancel && p.purpose !== 'competition_fee' && (
                <Button
                  variant="tertiary"
                  onClick={() => onCancel(p)}
                  aria-label={`Cancel payment ${p.description}`}
                >
                  Cancel payment
                </Button>
              )}
            </>
          )}
          <Button variant="tertiary" onClick={() => onDetails(p)} aria-label={`Details of ${p.description}`}>
            Details
          </Button>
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
    />
  );
}
