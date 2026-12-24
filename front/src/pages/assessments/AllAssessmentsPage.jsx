// AOS26: Assessments (all academies). Every assessment any academy has sent,
// newest first. Opening one shows the students who wrote it. No retakes;
// viewing the questions inside comes in version 2 (agreed 12 Dec).
import { PageHeader } from '../../components/PageHeader.jsx';
import { Select } from '../../components/ui/Select.jsx';
import { Loading, LoadFailed } from '../../components/LoadState.jsx';
import { useAcademyNames } from '../../lib/useAcademyNames.js';
import { useListQuery } from '../../lib/useListQuery.js';
import { AssessmentsTable } from '../academies/detail/tabs.jsx';

const STATUS_OPTIONS = [
  { value: '', label: 'All' },
  { value: 'sent', label: 'Open' },
  { value: 'closed', label: 'Closed' },
];

export function AllAssessmentsPage() {
  const { data, error, reload, values, setFilter, table } = useListQuery('/api/owner/assessments', {
    filters: ['academyId', 'status'],
  });
  const { academyId, status } = values;
  const { options: academyOptions } = useAcademyNames();

  return (
    <>
      <PageHeader title="Assessments" subtitle="Every assessment sent by every academy" />
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-end gap-3">
          <Select
            prefix="Academy"
            value={academyId}
            onChange={(e) => setFilter('academyId', e.target.value)}
            options={academyOptions}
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
          <AssessmentsTable
            assessments={data.assessments}
            showAcademy
            {...table}
            empty={{ icon: 'book', title: 'No assessments found', message: 'Try other filters.' }}
          />
        )}
      </div>
    </>
  );
}
