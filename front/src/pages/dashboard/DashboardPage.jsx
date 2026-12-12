// AOS26: S-01 Dashboard (M03). What needs the owner today: plans that end in
// the next 14 days (or have ended), money this month, and how many academies
// and students there are. "Remind" sends a WhatsApp reminder; WhatsApp isn't
// connected yet, so the API logs it as not sent and the page says so.
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { PageHeader } from '../../components/PageHeader.jsx';
import { Button } from '../../components/ui/Button.jsx';
import { StatCard } from '../../components/ui/StatCard.jsx';
import { Table } from '../../components/ui/Table.jsx';
import { Card } from '../../components/ui/Card.jsx';
import { Toast } from '../../components/ui/Toast.jsx';
import { Loading, LoadFailed } from '../../components/LoadState.jsx';
import { api } from '../../api/client.js';
import { useApi } from '../../lib/useApi.js';
import { daysFromNow, formatDate } from '../../lib/dates.js';
import { formatCount, formatPaise } from '../../lib/money.js';
import { StatusBadge } from '../academies/components/StatusBadge.jsx';

export function DashboardPage() {
  const navigate = useNavigate();
  const { data, error, reload } = useApi('/api/owner/dashboard');
  const [reminding, setReminding] = useState(null);
  const [toast, setToast] = useState(null);

  async function remind(row) {
    setReminding(row.academyId);
    try {
      const { sent } = await api(`/api/owner/academies/${row.academyId}/reminder`, {
        method: 'POST',
        body: {},
      });
      setToast(
        sent.status === 'sent'
          ? `Reminder sent to ${row.academyName} on WhatsApp.`
          : `Not sent: ${sent.error ?? 'WhatsApp is not connected yet.'} It is in ${row.academyName}'s message history.`,
      );
    } catch (err) {
      setToast(err.message);
    } finally {
      setReminding(null);
    }
  }

  const header = (
    <PageHeader
      title="Dashboard"
      subtitle="What needs your attention today"
      actions={
        // There is no public sign-up page: the owner adds every academy.
        <Button icon="plus" onClick={() => navigate('/academies/new')}>
          Add academy
        </Button>
      }
    />
  );
  if (error)
    return (
      <>
        {header}
        <LoadFailed what="the dashboard" error={error} onRetry={reload} />
      </>
    );
  if (!data)
    return (
      <>
        {header}
        <Loading what="the dashboard" />
      </>
    );

  const columns = [
    {
      key: 'academy',
      header: 'Academy',
      render: (r) => (
        <Link to={`/academies/${r.academyId}`} className="font-semibold text-brand hover:underline">
          {r.academyName}
        </Link>
      ),
    },
    { key: 'package', header: 'Package', render: (r) => r.packageName ?? '—' },
    {
      key: 'ends',
      header: 'Plan ends',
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
      render: (r) => (
        <span className="flex flex-col gap-1">
          <StatusBadge status={r.status} />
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
            icon="whatsapp"
            busy={reminding === r.academyId}
            onClick={() => remind(r)}
          >
            Remind
          </Button>
          <Button variant="secondary" onClick={() => navigate(`/academies/${r.academyId}`)}>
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
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <StatCard
            label="Renewals due"
            value={formatCount(data.renewalsDue.length)}
            helper="Next 14 days or ended"
          />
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
            to="/academies"
          />
          <StatCard
            label="Students"
            value={formatCount(data.students)}
            helper="See students"
            to="/students"
          />
        </div>
        {data.paymentsPending > 0 && (
          <Card title="Payments waiting">
            <p className="text-sm text-secondary">
              {formatCount(data.paymentsPending)} payment{data.paymentsPending === 1 ? ' is' : 's are'}{' '}
              waiting to be paid.{' '}
              <Link to="/payments?status=pending" className="font-semibold text-brand hover:underline">
                Open payments
              </Link>
            </p>
          </Card>
        )}
        <Table
          caption="Renewals due"
          columns={columns}
          rows={data.renewalsDue}
          rowKey="academyId"
          empty={{ icon: 'check', title: 'No renewals due', message: 'No plan ends in the next 14 days.' }}
        />
      </div>
      {toast && <Toast message={toast} onClose={() => setToast(null)} />}
    </>
  );
}
