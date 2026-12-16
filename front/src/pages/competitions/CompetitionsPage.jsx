// AOS26: S-15 Competitions list (M10).
import { useNavigate } from 'react-router';
import { PageHeader } from '../../components/PageHeader.jsx';
import { Button } from '../../components/ui/Button.jsx';
import { SearchField } from '../../components/ui/SearchField.jsx';
import { Select } from '../../components/ui/Select.jsx';
import { Badge } from '../../components/ui/Badge.jsx';
import { Table } from '../../components/ui/Table.jsx';
import { Loading, LoadFailed } from '../../components/LoadState.jsx';
import { useListQuery } from '../../lib/useListQuery.js';
import { formatDate } from '../../lib/dates.js';
import { COMP_STATUS_TONE } from './competitionStatus.js';

const pad = (n) => String(n).padStart(2, '0');

export function CompetitionsPage() {
  const navigate = useNavigate();
  const { data, error, reload, search, setSearch, query, values, setFilter, clearFilters } = useListQuery(
    '/api/owner/competitions',
    { filters: ['status'], paged: false },
  );
  const { status } = values;

  const columns = [
    {
      key: 'name',
      header: 'Name',
      sortValue: (r) => r.name,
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
      sortValue: (r) => r.examOpensAt,
      render: (c) => (
        <span className="tabular-nums">
          {formatDate(c.examOpensAt)} · {pad(c.fromHour)}:00–{pad(c.toHour)}:00
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      sortValue: (r) => r.statusWords,
      render: (c) => {
        return <Badge tone={COMP_STATUS_TONE[c.status] ?? 'neutral'}>{c.statusWords}</Badge>;
      },
    },
    {
      key: 'seats',
      header: 'Seats',
      sortValue: (r) => r.seatsUsed,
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
      sortValue: (r) => r.paidCount,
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
            globalSearch={false}
            onRowClick={(c) => navigate(`/competitions/${c.id}`)}
            empty={
              query || status
                ? {
                    icon: 'trophy',
                    title: `No competitions match '${query || status}'`,
                    action: (
                      <Button variant="secondary" onClick={clearFilters}>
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
