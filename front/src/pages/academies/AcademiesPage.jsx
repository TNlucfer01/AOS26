// AOS26: S-06 Academies (M04). Every academy in one data table, with its
// students and assessment credits as bars (amber at 80%, red at 100%), so
// the owner spots who is near a limit or an expiry. Tick academies to send them all
// one message (D-103).
// "Add academy" is the main action: there is no public sign-up.
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { PageHeader } from '../../components/PageHeader.jsx';
import { Table } from '../../components/ui/Table.jsx';
import { Button } from '../../components/ui/Button.jsx';
import { Checkbox } from '../../components/ui/Checkbox.jsx';
import { ProgressBar } from '../../components/ui/ProgressBar.jsx';
import { Select } from '../../components/ui/Select.jsx';
import { Toast } from '../../components/ui/Toast.jsx';
import { EmptyState } from '../../components/ui/EmptyState.jsx';
import { Loading, LoadFailed } from '../../components/LoadState.jsx';
import { useAddressFilters } from '../../lib/useAddressFilters.js';
import { pageChanged } from '../../lib/pageChange.js';
import { useApi } from '../../lib/useApi.js';
import { daysFromNow, formatDate } from '../../lib/dates.js';
import { AddAcademyDialog } from './components/AddAcademyDialog.jsx';
import { MarkPaidDialog } from './components/MarkPaidDialog.jsx';
import { StatusBadge } from './components/StatusBadge.jsx';
import { SendMessageDialog } from './detail/SendMessageDialog.jsx';

const STATUS_OPTIONS = [
  { value: '', label: 'All' },
  { value: 'active', label: 'Active' },
  { value: 'expiring', label: 'Expiring in 7 days' },
  { value: 'expired', label: 'Expired' },
  { value: 'pending_payment', label: 'Not paid yet' },
  { value: 'paused', label: 'Login paused' },
];

/** Added, but its first payment isn't recorded: no plan, limits or credits to show yet. */
const notPaidYet = (academy) => academy.actions.recordFirstPayment.ok;

export function AcademiesPage({ initialAddOpen = false }) {
  const navigate = useNavigate();
  const { values, query, setFilters } = useAddressFilters(['status']);
  const { status } = values;
  const { data, error, loading, reload } = useApi(`/api/owner/academies?${query}`, { keepOld: true });
  const [paying, setPaying] = useState(null);
  const [adding, setAdding] = useState(initialAddOpen);
  const [ticked, setTicked] = useState([]);
  const [writing, setWriting] = useState(false); // one message to the ticked ones
  const [toast, setToast] = useState(null);
  // Re-sync when the route changes initialAddOpen. Done during render (React's
  // "adjust state when a prop changes" pattern), not in an effect, to skip an extra render.
  const [prevInitialAddOpen, setPrevInitialAddOpen] = useState(initialAddOpen);
  if (initialAddOpen !== prevInitialAddOpen) {
    setPrevInitialAddOpen(initialAddOpen);
    setAdding(initialAddOpen);
  }

  // The rows of another status stay on the screen while the new ones load.
  const academies = data?.academies;
  // Only academies still in the list: one the Status filter hides gets nothing by surprise.
  const picked = (academies ?? []).filter((a) => ticked.includes(a.id));
  const allTicked = picked.length > 0 && picked.length === academies.length;
  const tick = (id) =>
    setTicked(ticked.includes(id) ? ticked.filter((other) => other !== id) : [...ticked, id]);

  const columns = [
    {
      key: 'tick',
      header: <span className="sr-only">Message</span>,
      render: (a) => (
        <Checkbox
          aria-label={`Select ${a.name}`}
          checked={ticked.includes(a.id)}
          onChange={() => tick(a.id)}
        />
      ),
    },
    {
      key: 'name',
      header: 'Academy',
      sortValue: (r) => r.name,
      render: (a) => (
        <Link to={`/academies/${a.id}`} className="flex flex-col font-semibold text-brand hover:underline">
          {a.name}
          <span className="text-xs font-normal text-secondary">{a.ownerName}</span>
        </Link>
      ),
    },
    {
      key: 'package',
      header: 'Package',
      sortValue: (r) => r.packageName,
      render: (a) => (a.packageName ? `${a.packageName} · ${a.months} mo` : '—'),
    },
    {
      key: 'students',
      header: 'Students',
      sortValue: (r) => (notPaidYet(r) ? null : r.studentsUsed),
      render: (a) => (notPaidYet(a) ? '—' : <ProgressBar used={a.studentsUsed} limit={a.studentLimit} />),
    },
    {
      key: 'credits',
      header: 'Assessment credits',
      sortValue: (r) => (notPaidYet(r) ? null : r.creditsTotal - r.creditsLeft),
      render: (a) =>
        notPaidYet(a) ? '—' : <ProgressBar used={a.creditsTotal - a.creditsLeft} limit={a.creditsTotal} />,
    },
    {
      key: 'ends',
      header: 'Plan ends',
      sortValue: (r) => r.planEndsAt,
      render: (a) =>
        a.planEndsAt ? (
          <div className="flex flex-col">
            <span className="tabular-nums">{formatDate(a.planEndsAt)}</span>
            <span className="text-xs text-secondary">{daysFromNow(a.planEndsAt)}</span>
          </div>
        ) : (
          '—'
        ),
    },
    {
      key: 'status',
      header: 'Status',
      sortValue: (a) => a.standingWords,
      render: (a) => <StatusBadge academy={a} />,
    },
    {
      key: 'actions',
      header: <span className="sr-only">Actions</span>,
      align: 'right',
      render: (a) => (
        <div className="flex flex-wrap justify-end gap-1">
          {notPaidYet(a) && (
            <Button variant="secondary" onClick={() => setPaying(a)} aria-label={`Mark ${a.name} as paid`}>
              Mark as paid
            </Button>
          )}
          <Button
            variant="tertiary"
            icon="edit"
            onClick={() => navigate(`/academies/${a.id}/edit`)}
            aria-label={`Edit ${a.name}`}
          >
            Edit
          </Button>
        </div>
      ),
    },
  ];

  const clear = () => setFilters({ status: '' });

  return (
    <>
      <PageHeader
        title={academies && !status && !loading ? `Academies (${academies.length})` : 'Academies'}
        subtitle="Every academy, with how much of its plan it has used."
        actions={
          <>
            <Button icon="plus" onClick={() => setAdding(true)}>
              Add academy
            </Button>
          </>
        }
      />

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Select
          prefix="Status"
          value={status}
          onChange={(e) => setFilters({ status: e.target.value })}
          options={STATUS_OPTIONS}
        />
        {academies?.length > 1 && (
          <Button variant="secondary" onClick={() => setTicked(allTicked ? [] : academies.map((a) => a.id))}>
            {allTicked ? 'Clear all' : `Select all (${academies.length})`}
          </Button>
        )}
        {picked.length > 0 && <Button onClick={() => setWriting(true)}>Message ({picked.length})</Button>}
      </div>

      {error && <LoadFailed what="the academies" error={error} onRetry={reload} />}
      {!academies ? (
        !error && <Loading what="academies" />
      ) : academies.length === 0 && status ? (
        <EmptyState
          icon="search"
          title="No academies match"
          message="No academy has this status."
          action={
            <Button variant="secondary" onClick={clear}>
              Clear filter
            </Button>
          }
        />
      ) : (
        <Table
          caption="Academies"
          columns={columns}
          rows={academies}
          empty={{
            icon: 'academy',
            title: 'No academies yet',
            message: 'Add your first academy. You can mark its payment as paid now or later.',
            action: <Button onClick={() => setAdding(true)}>Add academy</Button>,
          }}
        />
      )}

      <AddAcademyDialog
        open={adding}
        onClose={() => {
          setAdding(false);
          if (initialAddOpen) navigate('/academies', { replace: true });
        }}
        onAdded={pageChanged}
      />
      {paying && <MarkPaidDialog academy={paying} onClose={() => setPaying(null)} onPaid={pageChanged} />}
      {writing && (
        <SendMessageDialog
          open
          academies={picked}
          onClose={() => setWriting(false)}
          onDone={(message) => {
            setWriting(false);
            setTicked([]);
            setToast(message);
          }}
        />
      )}
      {toast && <Toast message={toast} onClose={() => setToast(null)} />}
    </>
  );
}
