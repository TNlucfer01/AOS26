// AOS26: S-15 Competitions list (M10).
import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { PageHeader } from '../../components/PageHeader.jsx';
import { Button } from '../../components/ui/Button.jsx';
import { SearchField } from '../../components/ui/SearchField.jsx';
import { Select } from '../../components/ui/Select.jsx';
import { Badge } from '../../components/ui/Badge.jsx';
import { Table } from '../../components/ui/Table.jsx';
import { Loading, LoadFailed } from '../../components/LoadState.jsx';
import { useApi } from '../../lib/useApi.js';
import { useDebounced } from '../../lib/useDebounced.js';
import { formatDate } from '../../lib/dates.js';

export const COMP_STATUS_BADGE = {
  draft: { tone: 'neutral', label: 'Draft' },
  registration_open: { tone: 'info', label: 'Registration' },
  exam_live: { tone: 'warning', label: 'Exam live' },
  marked: { tone: 'warning', label: 'Marked' },
  results_released: { tone: 'success', label: 'Results out' },
};

const pad = (n) => String(n).padStart(2, '0');

export function CompetitionsPage() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [search, setSearch] = useState(params.get('search') ?? '');
  const query = useDebounced(search.trim(), 300);
  const status = params.get('status') ?? '';

  const filters = new URLSearchParams();
  if (query) filters.set('search', query);
  if (status) filters.set('status', status);

  const { data, error, reload } = useApi(`/api/owner/competitions?${filters}`);

  function setFilter(key, value) {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
  }

  useEffect(() => {
    if ((params.get('search') ?? '') !== query) setFilter('search', query);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query]);

  const columns = [
    {
      key: 'name',
      header: 'Name',
      render: (c) => (
        <span className="flex flex-col">
          <span className="font-semibold text-primary">{c.name}</span>
          <span className="text-xs text-secondary">{c.code}</span>
        </span>
      ),
    },
    {
      key: 'exam',
      header: 'Exam',
      render: (c) => (
        <span className="tabular-nums">
          {formatDate(c.examOpensAt)} · {pad(c.fromHour)}:00–{pad(c.toHour)}:00
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (c) => {
        const b = COMP_STATUS_BADGE[c.status] ?? { tone: 'neutral', label: c.status };
        return <Badge tone={b.tone}>{b.label}</Badge>;
      },
    },
    {
      key: 'seats',
      header: 'Seats',
      align: 'right',
      render: (c) => (
        <span className="tabular-nums">
          {c.seatsUsed} / {c.seats}
        </span>
      ),
    },
    {
      key: 'paid',
      header: 'Paid',
      align: 'right',
      render: (c) => <span className="tabular-nums">{c.paidCount}</span>,
    },
  ];

  return (
    <>
      <PageHeader
        title="Competitions"
        subtitle="Timed exams across all levels"
        actions={
          <Button icon="plus" onClick={() => navigate('/competitions/new')}>
            New competition
          </Button>
        }
      />
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-end gap-3">
          <SearchField
            label="Search competitions"
            placeholder="Name or code…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="min-w-64 flex-1"
          />
          <Select
            prefix="Status"
            value={status}
            onChange={(e) => setFilter('status', e.target.value)}
            options={[
              { value: '', label: 'All statuses' },
              { value: 'draft', label: 'Draft' },
              { value: 'registration_open', label: 'Registration' },
              { value: 'exam_live', label: 'Exam live' },
              { value: 'marked', label: 'Marked' },
              { value: 'results_released', label: 'Results out' },
            ]}
          />
        </div>
        {error && <LoadFailed what="competitions" error={error} onRetry={reload} />}
        {!data && !error && <Loading what="competitions" />}
        {data && (
          <Table
            caption="Competitions"
            columns={columns}
            rows={data.competitions}
            onRowClick={(c) => navigate(`/competitions/${c.id}`)}
            empty={
              query || status
                ? {
                    icon: 'trophy',
                    title: `No competitions match '${query || status}'`,
                    action: (
                      <Button variant="secondary" onClick={() => setParams({}, { replace: true })}>
                        Clear filters
                      </Button>
                    ),
                  }
                : {
                    icon: 'trophy',
                    title: 'No competitions yet',
                    message: 'Create the first competition for academies to enter students.',
                    action: (
                      <Button icon="plus" onClick={() => navigate('/competitions/new')}>
                        New competition
                      </Button>
                    ),
                  }
            }
          />
        )}
      </div>
    </>
  );
}
