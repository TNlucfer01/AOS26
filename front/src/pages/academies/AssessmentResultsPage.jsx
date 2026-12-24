// AOS26: one assessment an academy ran, and the students who wrote it:
// name, marks and time taken (owner's spec, 11 Dec call).
// Each student's answers and time per question are already stored; the
// screen to show them is planned for version 2, so rows don't open yet.
import { Link, useLocation, useParams } from 'react-router';
import { PageHeader } from '../../components/PageHeader.jsx';
import { Table } from '../../components/ui/Table.jsx';
import { Icon } from '../../components/ui/Icon.jsx';
import { Loading, LoadFailed } from '../../components/LoadState.jsx';
import { useApi } from '../../lib/useApi.js';
import { formatDate } from '../../lib/dates.js';
import { formatDuration, formatMark } from '../../lib/format.js';
import { levelName } from '../../lib/levels.js';
import { AssessmentStatusBadge } from './components/AssessmentStatusBadge.jsx';

export function AssessmentResultsPage() {
  const { id, assessmentId } = useParams();
  const location = useLocation();
  const { data, error, reload } = useApi(`/api/owner/academies/${id}/assessments/${assessmentId}`);

  // Back goes where the owner came from (the academy's tab or the Assessments
  // page); opened directly, it goes to the academy's Assessments tab.
  const from = location.state?.from;
  const back = (
    <Link
      to={from ?? `/academies/${id}?tab=assessments`}
      className="mb-4 inline-flex items-center gap-1 text-sm font-semibold text-brand hover:underline"
    >
      <Icon name="chevron-left" size={16} />
      {location.state?.fromLabel ?? (data ? data.academy.name : 'Academy')}
    </Link>
  );

  if (error) {
    return (
      <>
        {back}
        <LoadFailed what="the results" error={error} onRetry={reload} />
      </>
    );
  }
  if (!data) {
    return <Loading what="results" />;
  }

  const { assessment: a, students } = data;
  const columns = [
    {
      key: 'name',
      header: 'Student',
      sortValue: (r) => r.name,
      render: (s) => (
        <div className="flex flex-col">
          <span className="font-semibold">{s.name}</span>
          <span className="text-xs text-secondary">
            {s.rollNo} · {levelName(s.level)}
          </span>
        </div>
      ),
    },
    {
      key: 'marks',
      header: 'Marks',
      sortValue: (r) => r.score,
      align: 'right',
      render: (s) => <span className="tabular-nums">{formatMark(s.score, s.outOf)}</span>,
    },
    {
      key: 'time',
      header: 'Time taken',
      sortValue: (r) => r.timeTakenSeconds,
      align: 'right',
      render: (s) => (
        <div className="flex flex-col items-end">
          <span className="tabular-nums">{formatDuration(s.timeTakenSeconds)}</span>
          {s.autoSubmitted && <span className="text-xs text-secondary">Time ran out</span>}
        </div>
      ),
    },
  ];

  return (
    <>
      {back}
      <PageHeader
        title={a.name}
        subtitle={`${a.code} · ${formatDate(a.sentAt)} · ${a.studentsTook} of ${a.studentsAssigned} students took it · average ${formatMark(a.averageScore, a.outOf)}`}
        actions={<AssessmentStatusBadge status={a.status} />}
      />
      <Table
        caption={`Students who wrote ${a.name}`}
        columns={columns}
        rows={students}
        empty={{
          icon: 'users',
          title: 'No one has written it yet',
          message: 'Students show here as soon as they hand it in.',
        }}
      />
    </>
  );
}
