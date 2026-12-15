// AOS26: Assessments (all academies). Every assessment any academy has sent,
// newest first. Opening one shows the students who wrote it. No retakes;
// viewing the questions inside comes in version 2 (agreed 12 Dec).
import { PageHeader } from '../../components/PageHeader.jsx';
import { SearchField } from '../../components/ui/SearchField.jsx';
import { Select } from '../../components/ui/Select.jsx';
import { Loading, LoadFailed } from '../../components/LoadState.jsx';
import { Pagination } from '../../components/Pagination.jsx';
import { useApi } from '../../lib/useApi.js';
import { useListQuery } from '../../lib/useListQuery.js';
import { AssessmentsTable } from '../academies/detail/tabs.jsx';

const STATUS_OPTIONS = [
  { value: '', label: 'All' },
  { value: 'sent', label: 'Open' },
  { value: 'closed', label: 'Closed' },
];

export function AllAssessmentsPage() {
  const { data, error, reload, search, setSearch, values, setFilter, setPage, sort, setSort } = useListQuery(
    '/api/owner/assessments',
    { filters: ['academyId', 'status'] },
  );
  const { academyId, status } = values;
  const names = useApi('/api/owner/academies/names');

  return (
    <>
      <PageHeader title="Assessments" subtitle="Every assessment sent by every academy" />
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-end gap-3">
          <SearchField
            label="Search assessments"
            placeholder="Name or code…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="min-w-64 flex-1"
          />
          <Select
            prefix="Academy"
            value={academyId}
            onChange={(e) => setFilter('academyId', e.target.value)}
            options={[
              { value: '', label: 'All academies' },
              ...(names.data?.academies ?? []).map((a) => ({ value: String(a.id), label: a.name })),
            ]}
          />
          <Select
            prefix="Status"
            value={status}
            onChange={(e) => setFilter('status', e.target.value)}
            options={STATUS_OPTIONS}
          />
        </div>
        {error && <LoadFailed what="assessments" error={error} onRetry={reload} />}
        {!data && !error && <Loading what="assessments" />}
        {data && (
          <>
            <AssessmentsTable
              assessments={data.assessments}
              showAcademy
              sort={sort}
              onSortChange={setSort}
              empty={{ icon: 'book', title: 'No assessments found', message: 'Try other filters.' }}
            />
            <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onPage={setPage} />
          </>
        )}
      </div>
    </>
  );
}
