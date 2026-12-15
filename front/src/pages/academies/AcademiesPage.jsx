// AOS26: S-06 Academies (M04). Every academy in one data table, with its
// students and assessment credits as bars (amber at 80%, red at 100%), so
// the owner spots who is near a limit or an expiry.
// "Add academy" is the main action: there is no public sign-up.
import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { PageHeader } from '../../components/PageHeader.jsx';
import { Table } from '../../components/ui/Table.jsx';
import { Button } from '../../components/ui/Button.jsx';
import { Alert } from '../../components/ui/Alert.jsx';
import { ProgressBar } from '../../components/ui/ProgressBar.jsx';
import { SearchField } from '../../components/ui/SearchField.jsx';
import { Select } from '../../components/ui/Select.jsx';
import { Toast } from '../../components/ui/Toast.jsx';
import { EmptyState } from '../../components/ui/EmptyState.jsx';
import { api } from '../../api/client.js';
import { useDebounced } from '../../lib/useDebounced.js';
import { daysFromNow, formatDate } from '../../lib/dates.js';
import { AddAcademyDialog } from './components/AddAcademyDialog.jsx';
import { MarkPaidDialog } from './components/MarkPaidDialog.jsx';
import { StatusBadge } from './components/StatusBadge.jsx';

const STATUS_OPTIONS = [
  { value: '', label: 'All' },
  { value: 'active', label: 'Active' },
  { value: 'expiring', label: 'Expiring in 7 days' },
  { value: 'expired', label: 'Expired' },
  { value: 'pending_payment', label: 'Not paid yet' },
  { value: 'paused', label: 'Login paused' },
];

export function AcademiesPage({ initialAddOpen = false }) {
  const navigate = useNavigate();
  const location = useLocation();
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const settledSearch = useDebounced(search.trim());
  const [result, setResult] = useState(null); // { academies, search, status }
  const [loadError, setLoadError] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const [paying, setPaying] = useState(null);
  const [adding, setAdding] = useState(initialAddOpen);
  // Re-sync when the route changes initialAddOpen. Done during render (React's
  // "adjust state when a prop changes" pattern), not in an effect, to skip an extra render.
  const [prevInitialAddOpen, setPrevInitialAddOpen] = useState(initialAddOpen);
  if (initialAddOpen !== prevInitialAddOpen) {
    setPrevInitialAddOpen(initialAddOpen);
    setAdding(initialAddOpen);
  }
  // A message passed from Add / Edit academy, e.g. "Sri Abacus added."
  const [toast, setToast] = useState(location.state?.saved ?? null);
  // Forget that message once read, so a page refresh doesn't show it again.
  useEffect(() => {
    if (location.state?.saved) navigate('.', { replace: true, state: null });
  }, [location.state, navigate]);

  useEffect(() => {
    let current = true;
    const params = new URLSearchParams();
    if (settledSearch) params.set('search', settledSearch);
    if (status) params.set('status', status);
    api(`/api/owner/academies?${params}`)
      .then((d) => {
        if (!current) return;
        setResult({ academies: d.academies, search: settledSearch, status });
        setLoadError(null);
      })
      .catch((err) => current && setLoadError(err.message));
    return () => {
      current = false;
    };
  }, [settledSearch, status, attempt]);

  function paid(academy) {
    setResult((r) => ({ ...r, academies: r.academies.map((a) => (a.id === academy.id ? academy : a)) }));
  }

  const columns = [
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
      sortValue: (r) => (r.status === 'pending_payment' ? null : r.studentsUsed),
      render: (a) =>
        a.status === 'pending_payment' ? '—' : <ProgressBar used={a.studentsUsed} limit={a.studentLimit} />,
    },
    {
      key: 'credits',
      header: 'Assessment credits',
      sortValue: (r) => (r.status === 'pending_payment' ? null : r.creditsUsed),
      render: (a) =>
        a.status === 'pending_payment' ? '—' : <ProgressBar used={a.creditsUsed} limit={a.creditsTotal} />,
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
        <div className="flex justify-end gap-1">
          {a.status === 'pending_payment' && (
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

  const filtered = Boolean(result?.search || result?.status);
  const clear = () => {
    setSearch('');
    setStatus('');
  };

  return (
    <>
      <PageHeader
        title={result && !filtered ? `Academies (${result.academies.length})` : 'Academies'}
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
        <SearchField
          label="Search academies"
          placeholder="Search name, owner, phone or email"
          className="w-80"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <Select
          prefix="Status"
          value={status}
          onChange={(e) => setStatus(e.target.value)}
          options={STATUS_OPTIONS}
        />
      </div>

      {loadError ? (
        <Alert tone="danger" title="Couldn't load the academies.">
          <p>{loadError}</p>
          <Button
            variant="tertiary"
            icon="refresh"
            onClick={() => setAttempt((n) => n + 1)}
            className="mt-2 -ml-4"
          >
            Try again
          </Button>
        </Alert>
      ) : !result ? (
        <p className="text-sm text-secondary" role="status">
          Loading academies…
        </p>
      ) : result.academies.length === 0 && filtered ? (
        <EmptyState
          icon="search"
          title="No academies match"
          message={result.search ? `Nothing matches “${result.search}”.` : 'No academy has this status.'}
          action={
            <Button variant="secondary" onClick={clear}>
              Clear search and filter
            </Button>
          }
        />
      ) : (
        <Table
          caption="Academies"
          columns={columns}
          rows={result.academies}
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
        onAdded={() => setAttempt((n) => n + 1)}
      />
      {paying && <MarkPaidDialog academy={paying} onClose={() => setPaying(null)} onPaid={paid} />}
      {toast && <Toast message={toast} onClose={() => setToast(null)} duration={6000} />}
    </>
  );
}
