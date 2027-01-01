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
import { useAcademyNames } from '../../lib/useAcademyNames.js';
import { pageChanged } from '../../lib/pageChange.js';
import { useListQuery } from '../../lib/useListQuery.js';
import { formatPaise } from '../../lib/money.js';
import { PaymentsTable } from './components/PaymentsTable.jsx';
import { usePaymentActions } from './components/usePaymentActions.jsx';
import { RecordPaymentDialog } from './components/RecordPaymentDialog.jsx';
import { RevenueChart } from './components/RevenueChart.jsx';
import { rangeWords } from './components/revenueChartModel.js';
import { useRevenue } from './components/useRevenue.js';

const STATUS_OPTIONS = [
  { value: '', label: 'All' },
  { value: 'pending', label: 'Waiting' },
  { value: 'paid', label: 'Paid' },
  { value: 'needs_look', label: 'Needs a look' },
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
  const { data, error, reload, values, filters, setFilter, table } = useListQuery('/api/owner/payments', {
    filters: ['academyId', 'status', 'method', 'purpose'],
  });
  const { academyId, status, method, purpose } = values;
  const [recording, setRecording] = useState(false);
  const [toast, setToast] = useState(null);
  const { academies, options: academyOptions, failed: namesFailed } = useAcademyNames();

  const revenue = useRevenue(academyId);
  const dates = revenue.data && rangeWords(revenue.data); // the cards follow the chart's range

  const { start, dialogs } = usePaymentActions({ say: setToast });

  async function exportCsv() {
    try {
      await download(`/api/owner/payments/export.csv?${filters}`, 'aos26-payments.csv');
    } catch (err) {
      setToast(err);
    }
  }

  return (
    <>
      <PageHeader
        title="Payments"
        subtitle="Every payment from every academy"
        actions={
          <>
            <Button variant="secondary" icon="refresh" onClick={pageChanged}>
              Refresh
            </Button>
            <Button variant="secondary" icon="download" onClick={exportCsv}>
              Export CSV
            </Button>
            <Button icon="plus" onClick={() => setRecording(true)}>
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
          <RevenueChart {...revenue} />
          {data && (
            <StatCard
              label="Received in the last 30 days"
              value={formatPaise(data.receivedLast30DaysPaise)}
              className="justify-center"
            />
          )}
        </div>
        {revenue.data && (
          <div className="grid gap-4 sm:grid-cols-3">
            <StatCard label="Packages" value={formatPaise(revenue.data.packagesPaise)} helper={dates} />
            <StatCard label="Add-ons" value={formatPaise(revenue.data.addonsPaise)} helper={dates} />
            <StatCard
              label="Competition fees"
              value={formatPaise(revenue.data.competitionFeesPaise)}
              helper={dates}
            />
          </div>
        )}
        {namesFailed && <LoadFailed {...namesFailed} />}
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
            {...table}
            onAction={start}
            empty={{ icon: 'rupee', title: 'No payments found', message: 'Try other filters.' }}
          />
        )}
      </div>
      {dialogs}
      {recording && (
        <RecordPaymentDialog
          academies={academies}
          onClose={() => {
            setRecording(false);
            pageChanged(); // refused, a waiting payment can turn out paid on Razorpay
          }}
          onDone={() => {
            setRecording(false);
            setToast('Payment recorded.');
            pageChanged();
          }}
        />
      )}
      {toast && <Toast message={toast} onClose={() => setToast(null)} />}
    </>
  );
}
