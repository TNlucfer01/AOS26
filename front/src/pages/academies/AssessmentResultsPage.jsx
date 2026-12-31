// AOS26: one assessment an academy ran, for the owner, who only looks: how it
// went overall and in each level, every student who took it with their rank,
// marks, accuracy and time, and who hasn't taken it (owner's ask, 29 Dec).
// The name of a student who took it opens their answers (D-98); the name of one
// who hasn't opens the student's page.
import { Link, useLocation, useParams } from 'react-router';
import { PageHeader } from '../../components/PageHeader.jsx';
import { Card } from '../../components/ui/Card.jsx';
import { StatCard } from '../../components/ui/StatCard.jsx';
import { Table } from '../../components/ui/Table.jsx';
import { Icon } from '../../components/ui/Icon.jsx';
import { Loading, LoadFailed } from '../../components/LoadState.jsx';
import { useApi } from '../../lib/useApi.js';
import { formatDate, formatDateTime } from '../../lib/dates.js';
import { formatDuration, formatMark, formatPercent } from '../../lib/format.js';
import { levelName } from '../../lib/levels.js';
import { AssessmentStatusBadge } from './components/AssessmentStatusBadge.jsx';

const numbers = (text) => <span className="tabular-nums">{text}</span>;

/** The student's name as a link, with a small line under it. */
function StudentName({ student, under, to, state }) {
  return (
    <div className="flex flex-col">
      <Link to={to} state={state} className="font-semibold text-brand hover:underline">
        {student.name}
      </Link>
      <span className="text-xs text-secondary">{under}</span>
    </div>
  );
}

const levelColumns = [
  { key: 'level', header: 'Level', sortValue: (r) => r.level, render: (r) => levelName(r.level) },
  {
    key: 'took',
    header: 'Took it',
    sortValue: (r) => r.took,
    align: 'right',
    render: (r) => numbers(`${r.took} of ${r.assigned}`),
  },
  {
    key: 'average',
    header: 'Average',
    sortValue: (r) => r.average,
    align: 'right',
    render: (r) => numbers(formatMark(r.average, r.outOf)),
  },
  {
    key: 'best',
    header: 'Best',
    sortValue: (r) => r.best,
    align: 'right',
    render: (r) => numbers(formatMark(r.best, r.outOf)),
  },
  {
    key: 'accuracy',
    header: 'Accuracy',
    sortValue: (r) => r.averageAccuracyPercent,
    align: 'right',
    render: (r) => numbers(formatPercent(r.averageAccuracyPercent)),
  },
  {
    key: 'time',
    header: 'Average time',
    sortValue: (r) => r.averageTimeSeconds,
    align: 'right',
    render: (r) => numbers(formatDuration(r.averageTimeSeconds)),
  },
];

/** Opens the student's answers. The state goes along so that Back there can bring it back here. */
function AnswersLink({ student }) {
  const { pathname, state } = useLocation();
  return (
    <StudentName
      student={student}
      under={`${student.rollNo} · ${levelName(student.level)}`}
      to={`${pathname}/attempts/${student.attemptId}`}
      state={state}
    />
  );
}

const studentColumns = [
  {
    key: 'name',
    header: 'Student',
    sortValue: (r) => r.name,
    render: (r) => <AnswersLink student={r} />,
  },
  {
    key: 'rank',
    header: 'Rank in level',
    sortValue: (r) => r.rank,
    align: 'right',
    render: (r) => numbers(r.rank ?? '—'),
  },
  {
    key: 'marks',
    header: 'Marks',
    sortValue: (r) => r.score,
    align: 'right',
    render: (r) => numbers(formatMark(r.score, r.outOf)),
  },
  {
    key: 'accuracy',
    header: 'Accuracy',
    sortValue: (r) => r.accuracyPercent,
    align: 'right',
    render: (r) => numbers(formatPercent(r.accuracyPercent)),
  },
  {
    key: 'time',
    header: 'Time taken',
    sortValue: (r) => r.timeTakenSeconds,
    align: 'right',
    render: (r) => (
      <div className="flex flex-col items-end">
        {numbers(formatDuration(r.timeTakenSeconds))}
        {r.autoSubmitted && <span className="text-xs text-secondary">Time ran out</span>}
      </div>
    ),
  },
  {
    key: 'handedIn',
    header: 'Handed in',
    sortValue: (r) => r.submittedAt,
    align: 'right',
    render: (r) => numbers(formatDateTime(r.submittedAt) || '—'),
  },
];

const notTakenColumns = [
  {
    key: 'name',
    header: 'Student',
    sortValue: (r) => r.name,
    render: (r) => <StudentName student={r} under={r.rollNo} to={`/students/${r.id}`} />,
  },
  { key: 'level', header: 'Level', sortValue: (r) => r.levelName, render: (r) => r.levelName },
  { key: 'state', header: 'Status', sortValue: (r) => r.stateWords, render: (r) => r.stateWords },
];

/** "Closed 26 Dec 2026, 6:00 pm", or when it will end. */
function endWords({ status, closedAt, endsAt }) {
  if (status === 'closed') return closedAt && `Closed ${formatDateTime(closedAt)}`;
  return endsAt && `Ends ${formatDateTime(endsAt)}`;
}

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

  const { academy, assessment: a, summary, levels, students, notTaken } = data;
  const facts = [
    a.code,
    academy.name,
    `Sent ${formatDate(a.sentAt)}`,
    `${a.timeLimitMinutes} minute${a.timeLimitMinutes === 1 ? '' : 's'}`,
    endWords(a),
  ];

  return (
    <>
      {back}
      <PageHeader
        title={a.name}
        subtitle={facts.filter(Boolean).join(' · ')}
        actions={<AssessmentStatusBadge status={a.status} />}
      />
      <div className="flex flex-col gap-6">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <StatCard label="Took it" value={`${summary.took} of ${summary.assigned}`} />
          <StatCard label="Average marks" value={summary.averageWords ?? '—'} />
          <StatCard label="Best marks" value={summary.bestWords ?? '—'} />
          <StatCard label="Average time" value={formatDuration(summary.averageTimeSeconds)} />
        </div>

        <Card title="By level">
          <Table
            caption={`Results of ${a.name} by level`}
            columns={levelColumns}
            rows={levels}
            rowKey="level"
            empty={{ icon: 'users', title: 'It has no students' }}
          />
        </Card>

        <Card title={`Students who took it (${students.length})`}>
          <Table
            caption={`Students who took ${a.name}`}
            columns={studentColumns}
            rows={students}
            empty={{
              icon: 'users',
              title: 'No one has taken it yet',
              message: 'Students show here as soon as they hand it in.',
            }}
          />
        </Card>

        {notTaken.length > 0 && (
          <Card title={`Students who haven’t taken it (${notTaken.length})`}>
            <Table
              caption={`Students who haven’t taken ${a.name}`}
              columns={notTakenColumns}
              rows={notTaken}
            />
          </Card>
        )}
      </div>
    </>
  );
}
