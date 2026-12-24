// AOS26: S-09 Payments (M06). Every payment from every academy, newest
// first. Waiting payments can be marked paid by hand (cash, UPI, bank…) or
// sent as a Razorpay link. "Record payment" marks a waiting payment paid, or
// records an add-on that was paid by hand. The revenue chart at the top
// (components/RevenueChart.jsx) follows the Academy filter and Refresh.
import { useState } from 'react';
import { PageHeader } from '../../components/PageHeader.jsx';
import { Button } from '../../components/ui/Button.jsx';
import { Select } from '../../components/ui/Select.jsx';
import { StatCard } from '../../components/ui/StatCard.jsx';
import { Alert } from '../../components/ui/Alert.jsx';
import { Toast } from '../../components/ui/Toast.jsx';
import { Loading, LoadFailed } from '../../components/LoadState.jsx';
import { download } from '../../api/client.js';
import { useApi } from '../../lib/useApi.js';
import { useListQuery } from '../../lib/useListQuery.js';
import { formatPaise } from '../../lib/money.js';
import { PaymentsTable } from './components/PaymentsTable.jsx';
import { MarkPaymentPaidDialog } from './components/MarkPaymentPaidDialog.jsx';
import { RazorpayLinkDialog } from './components/RazorpayLinkDialog.jsx';
import { CancelPaymentDialog } from './components/CancelPaymentDialog.jsx';
import { RecordPaymentDialog } from './components/RecordPaymentDialog.jsx';
import { RevenueChart } from './components/RevenueChart.jsx';
import { PaymentDetailDialog } from './components/PaymentDetailDialog.jsx';

const STATUS_OPTIONS = [
  { value: '', label: 'All' },
  { value: 'pending', label: 'Waiting' },
  { value: 'paid', label: 'Paid' },
  { value: 'failed', label: 'Failed' },
];
const METHOD_OPTIONS = [
  { value: '', label: 'All' },
  { value: 'razorpay', label: 'Razorpay' },
  { value: 'manual', label: 'By hand' },
];
const PURPOSE_OPTIONS = [
  { value: '', label: 'All' },
  { value: 'packages', label: 'Packages' },
  { value: 'addons', label: 'Add-ons' },
  { value: 'competition_fee', label: 'Competition fees' },
];

export function PaymentsPage() {
  const {
    data,
    error,
    reload: reloadList,
    search,
    setSearch,
    values,
    filters,
    setFilter,
    setPage,
    setPageSize,
    sort,
    setSort,
  } = useListQuery('/api/owner/payments', { filters: ['academyId', 'status', 'method', 'purpose'] });
  const { academyId, status, method, purpose } = values;
  const [range, setRange] = useState('30d');
  const [dialog, setDialog] = useState(null); // { kind, payment }
  const [toast, setToast] = useState(null);
  const names = useApi('/api/owner/academies/names');

  const revQuery = new URLSearchParams({ range });
  if (academyId) revQuery.set('academyId', academyId);
  const revenue = useApi(`/api/owner/payments/revenue?${revQuery}`, { keepOld: true });

  // Refresh reloads both the table and the revenue chart/summary cards.
  const reload = () => {
    reloadList();
    revenue.reload();
  };

  function done(message) {
    setDialog(null);
    if (message) setToast(message);
    reload();
  }

  const academyOptions = [
    { value: '', label: 'All academies' },
    ...(names.data?.academies ?? []).map((a) => ({ value: String(a.id), label: a.name })),
  ];

  async function exportCsv() {
    try {
      await download(`/api/owner/payments/export.csv?${filters}`, 'aos26-payments.csv');
    } catch (err) {
      setToast(err.message);
    }
  }

  return (
    <>
      <PageHeader
        title="Payments"
        subtitle="Every payment from every academy"
        actions={
          <>
            <Button variant="secondary" icon="refresh" onClick={reload}>
              Refresh
            </Button>
            <Button variant="secondary" icon="download" onClick={exportCsv}>
              Export CSV
            </Button>
            <Button icon="plus" onClick={() => setDialog({ kind: 'record' })}>
              Record payment
            </Button>
          </>
        }
      />
      <div className="flex flex-col gap-4">
        {data && !data.razorpayReady && (
          <Alert tone="info" title="Razorpay isn’t set up on the server yet.">
            Payment links work once the Razorpay keys are added to the API’s settings. Marking paid by hand
            works now.
          </Alert>
        )}
        {/* One row: a long, low chart, and the 30-day total in a narrow card on the right. */}
        <div className="grid gap-4 lg:grid-cols-[1fr_260px]">
          <RevenueChart
            range={range}
            onRangeChange={setRange}
            data={revenue.data}
            error={revenue.error}
            reload={revenue.reload}
          />
          {data && (
            <StatCard
              label="Received in the last 30 days"
              value={formatPaise(data.receivedLast30DaysPaise)}
              className="justify-center"
            />
          )}
        </div>
        {revenue.data && (
          <div className="grid gap-4 sm:grid-cols-2">
            <StatCard label="Packages" value={formatPaise(revenue.data.packagesPaise)} />
            <StatCard label="Add-ons" value={formatPaise(revenue.data.addonsPaise)} />
          </div>
        )}
        <div className="flex flex-wrap items-end gap-3">
          <Select
            prefix="Academy"
            value={academyId}
            onChange={(e) => setFilter('academyId', e.target.value)}
            options={academyOptions}
          />
          <Select
            prefix="Purpose"
            value={purpose}
            onChange={(e) => setFilter('purpose', e.target.value)}
            options={PURPOSE_OPTIONS}
          />
          <Select
            prefix="Status"
            value={status}
            onChange={(e) => setFilter('status', e.target.value)}
            options={STATUS_OPTIONS}
          />
          <Select
            prefix="Method"
            value={method}
            onChange={(e) => setFilter('method', e.target.value)}
            options={METHOD_OPTIONS}
          />
        </div>
        {error && <LoadFailed what="payments" error={error} onRetry={reload} />}
        {!data && !error && <Loading what="payments" />}
        {data && (
          <PaymentsTable
            payments={data.payments}
            sort={sort}
            onSortChange={setSort}
            server={{
              page: data.page,
              pageSize: data.pageSize,
              total: data.total,
              onPageChange: setPage,
              onPageSizeChange: setPageSize,
              search,
              onSearchChange: setSearch,
            }}
            onMarkPaid={(p) => setDialog({ kind: 'mark', payment: p })}
            onLink={(p) => setDialog({ kind: 'link', payment: p })}
            onCancel={(p) => setDialog({ kind: 'cancel', payment: p })}
            onDetails={(p) => setDialog({ kind: 'details', payment: p })}
            empty={{ icon: 'rupee', title: 'No payments found', message: 'Try other filters.' }}
          />
        )}
      </div>
      {dialog?.kind === 'mark' && (
        <MarkPaymentPaidDialog
          payment={dialog.payment}
          onClose={() => setDialog(null)}
          onDone={() => done('Marked as paid.')}
        />
      )}
      {dialog?.kind === 'link' && (
        <RazorpayLinkDialog payment={dialog.payment} onClose={() => setDialog(null)} onDone={reload} />
      )}
      {dialog?.kind === 'cancel' && (
        <CancelPaymentDialog
          payment={dialog.payment}
          onClose={() => setDialog(null)}
          onDone={() => done('Payment cancelled.')}
        />
      )}
      {dialog?.kind === 'details' && (
        <PaymentDetailDialog paymentId={dialog.payment.id} onClose={() => setDialog(null)} />
      )}
      {dialog?.kind === 'record' && (
        <RecordPaymentDialog
          academies={names.data?.academies ?? []}
          onClose={() => setDialog(null)}
          onDone={() => done('Payment recorded.')}
        />
      )}
      {toast && <Toast message={toast} onClose={() => setToast(null)} />}
    </>
  );
}
