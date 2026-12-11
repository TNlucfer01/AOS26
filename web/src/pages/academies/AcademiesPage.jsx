// AOS26: S-06 Academies (M04). Every academy in one data table, with its
// students and assessment credits as bars (amber at 80%, red at 100%), so
// the owner spots who is near a limit or an expiry.
// "Add academy" is the main action: there is no public sign-up.
import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { PageHeader } from '../../layout/PageHeader.jsx';
import { Table } from '../../components/Table.jsx';
import { Button } from '../../components/Button.jsx';
import { Badge } from '../../components/Badge.jsx';
import { Alert } from '../../components/Alert.jsx';
import { ProgressBar } from '../../components/ProgressBar.jsx';
import { SearchField } from '../../components/SearchField.jsx';
import { Select } from '../../components/Select.jsx';
import { Toast } from '../../components/Toast.jsx';
import { EmptyState } from '../../components/EmptyState.jsx';
import { api } from '../../lib/api.js';
import { daysFromNow, formatDate } from '../../lib/dates.js';
import { MarkPaidDialog } from './MarkPaidDialog.jsx';

const STATUS_OPTIONS = [
  { value: '', label: 'All' },
  { value: 'active', label: 'Active' },
  { value: 'expiring', label: 'Expiring in 7 days' },
  { value: 'expired', label: 'Expired' },
  { value: 'pending_payment', label: 'Not paid yet' },
];

// Badge: always a word, never colour alone (Figma rule).
function StatusBadge({ status }) {
  if (status === 'active') return <Badge tone="success">Active</Badge>;
  if (status === 'expired') return <Badge tone="danger">Expired</Badge>;
  return (
    <Badge tone="warning" icon="circle">
      Not paid yet
    </Badge>
  );
}

/** Waits until typing stops for `ms`, so the list isn't reloaded on every key. */
function useDebounced(value, ms = 300) {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return settled;
}

export function AcademiesPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const settledSearch = useDebounced(search.trim());
  const [result, setResult] = useState(null); // { academies, search, status }
  const [loadError, setLoadError] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const [paying, setPaying] = useState(null);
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
      render: (a) => (
        <div className="flex flex-col">
          <span className="font-semibold">{a.name}</span>
          <span className="text-xs text-secondary">{a.ownerName}</span>
        </div>
      ),
    },
    {
      key: 'package',
      header: 'Package',
      render: (a) => (a.packageName ? `${a.packageName} · ${a.months} mo` : '—'),
    },
    {
      key: 'students',
      header: 'Students',
      render: (a) =>
        a.status === 'pending_payment' ? '—' : <ProgressBar used={a.studentsUsed} limit={a.studentLimit} />,
    },
    {
      key: 'credits',
      header: 'Assessment credits',
      render: (a) =>
        a.status === 'pending_payment' ? '—' : <ProgressBar used={a.creditsUsed} limit={a.creditsTotal} />,
    },
    {
      key: 'ends',
      header: 'Plan ends',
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
    { key: 'status', header: 'Status', render: (a) => <StatusBadge status={a.status} /> },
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
          <Button icon="plus" onClick={() => navigate('/academies/new')}>
            Add academy
          </Button>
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
            action: <Button onClick={() => navigate('/academies/new')}>Add academy</Button>,
          }}
        />
      )}

      {paying && <MarkPaidDialog academy={paying} onClose={() => setPaying(null)} onPaid={paid} />}
      {toast && <Toast message={toast} onClose={() => setToast(null)} duration={6000} />}
    </>
  );
}
