// AOS26: S-01 Dashboard (M03). What needs the owner today: plans that end in
// the next 14 days (or have ended), the payments still waiting (each one
// named, with Mark as paid), money this month and the revenue chart, and how
// many academies and students there are. Renew opens the academy with its Renew
// dialog open. "Remind" sends an email and a Phone alert, and the page says
// what happened to each. Under them are the cards of InsightCards.jsx.
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { PageHeader } from '../../components/PageHeader.jsx';
import { Button } from '../../components/ui/Button.jsx';
import { StatCard } from '../../components/ui/StatCard.jsx';
import { Table } from '../../components/ui/Table.jsx';
import { Alert } from '../../components/ui/Alert.jsx';
import { Card } from '../../components/ui/Card.jsx';
import { Toast } from '../../components/ui/Toast.jsx';
import { Loading, LoadFailed } from '../../components/LoadState.jsx';
import { api } from '../../api/client.js';
import { useApi } from '../../lib/useApi.js';
import { daysFromNow, formatDate } from '../../lib/dates.js';
import { formatCount, formatPaise } from '../../lib/money.js';
import { sentToast } from '../../lib/sentToast.js';
import { StatusBadge } from '../academies/components/StatusBadge.jsx';
import { PaymentsTable } from '../payments/components/PaymentsTable.jsx';
import { RevenueChart } from '../payments/components/RevenueChart.jsx';
import { usePaymentActions } from '../payments/components/usePaymentActions.jsx';
import { useRevenue } from '../payments/components/useRevenue.js';
import { InsightCards } from './InsightCards.jsx';

/** The payments still waiting, by name, so the owner sees which ones they are. */
function WaitingPayments({ say }) {
  const { data, error, reload } = useApi('/api/owner/payments?status=pending');
  const { start, dialogs } = usePaymentActions({ say });
  const failed = error && <LoadFailed what="the waiting payments" error={error} onRetry={reload} />;
  if (!data) return failed || <Loading what="the waiting payments" />;
  if (data.payments.length === 0) return null;

  return (
    <Card title="Payments waiting">
      <div className="flex flex-col gap-3">
        {failed}
        <PaymentsTable payments={data.payments} onAction={start} />
        {data.total > data.payments.length && (
          <Link to="/payments?status=pending" className="text-sm font-semibold text-brand hover:underline">
            See all {formatCount(data.total)} waiting payments
          </Link>
        )}
      </div>
      {dialogs}
    </Card>
  );
}

/** Money that came in but added nothing: only the owner can check it. */
function PaymentsToCheck({ count }) {
  return (
    <Alert
      tone="warning"
      title={count === 1 ? '1 payment needs a look' : `${formatCount(count)} payments need a look`}
    >
      Paid in the last 30 days, but it added nothing or was paid twice.{' '}
      <Link to="/payments?status=needs_look" className="font-semibold text-brand hover:underline">
        See why
      </Link>
    </Alert>
  );
}

export function DashboardPage() {
  const navigate = useNavigate();
  const { data, error, reload } = useApi('/api/owner/dashboard');
  const revenue = useRevenue();
  const [reminding, setReminding] = useState(null);
  const [toast, setToast] = useState(null);

  async function remind(row) {
    setReminding(row.academyId);
    try {
      const { sent } = await api(`/api/owner/academies/${row.academyId}/reminder`, {
        method: 'POST',
        body: {},
      });
      setToast(sentToast(sent, `${row.academyName}: `));
    } catch (err) {
      setToast(err);
    } finally {
      setReminding(null);
    }
  }

  const header = <PageHeader title="Dashboard" subtitle="What needs your attention today" />;
  const failed = error && <LoadFailed what="the dashboard" error={error} onRetry={reload} />;
  if (!data)
    return (
      <>
        {header}
        {failed || <Loading what="the dashboard" />}
      </>
    );

  const columns = [
    {
      key: 'academy',
      header: 'Academy',
      sortValue: (r) => r.academyName,
      render: (r) => (
        <Link to={`/academies/${r.academyId}`} className="font-semibold text-brand hover:underline">
          {r.academyName}
        </Link>
      ),
    },
    {
      key: 'package',
      header: 'Package',
      sortValue: (r) => r.packageName,
      render: (r) => r.packageName ?? '—',
    },
    {
      key: 'ends',
      header: 'Plan ends',
      sortValue: (r) => r.planEndsAt,
      render: (r) => (
        <span className="flex flex-col tabular-nums">
          {formatDate(r.planEndsAt)}
          <span className="text-xs text-secondary">{daysFromNow(r.planEndsAt)}</span>
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      sortValue: (r) => r.standingWords,
      render: (r) => (
        <span className="flex flex-col items-start gap-1">
          <StatusBadge academy={r} />
          {r.renewalWaiting && <span className="text-xs text-secondary">Renewal waiting for payment</span>}
        </span>
      ),
    },
    {
      key: 'actions',
      header: <span className="sr-only">Actions</span>,
      align: 'right',
      render: (r) => (
        <div className="flex justify-end gap-1">
          <Button
            variant="tertiary"
            busy={reminding === r.academyId}
            busyLabel="Sending…"
            aria-label={`Remind ${r.academyName}`}
            onClick={() => remind(r)}
          >
            Remind
          </Button>
          <Button
            variant="secondary"
            aria-label={`Renew ${r.academyName}`}
            onClick={() => navigate(`/academies/${r.academyId}?dialog=renew`)}
          >
            Renew
          </Button>
        </div>
      ),
    },
  ];

  return (
    <>
      {header}
      <div className="flex flex-col gap-6">
        {failed}
        {data.paymentsNeedLook > 0 && <PaymentsToCheck count={data.paymentsNeedLook} />}
        <div className="grid gap-4 sm:grid-cols-3">
          <StatCard
            label="Money this month"
            value={formatPaise(data.moneyThisMonthPaise)}
            helper="See payments"
            to="/payments"
          />
          <StatCard
            label="Active academies"
            value={formatCount(data.activeAcademies)}
            helper={`${formatCount(data.expiredAcademies)} expired · ${formatCount(data.waitingFirstPayment)} not paid yet`}
            to="/academies?status=active"
          />
          <StatCard
            label="Students"
            value={formatCount(data.students)}
            helper="See students"
            to="/students"
          />
        </div>
        <RevenueChart {...revenue} />
        {data.paymentsPending > 0 && <WaitingPayments say={setToast} />}
        <Card title="Renewals due">
          <Table
            caption="Renewals due"
            columns={columns}
            rows={data.renewalsDue}
            rowKey="academyId"
            empty={{ icon: 'check', title: 'No renewals due', message: 'No plan ends in the next 14 days.' }}
          />
        </Card>
        <InsightCards say={setToast} />
      </div>
      {toast && <Toast message={toast} onClose={() => setToast(null)} />}
    </>
  );
}
