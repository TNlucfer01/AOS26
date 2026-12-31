// AOS26: one student's answers in an Assessment, question by question (D-98):
// what they wrote, the right answer, and Right, Wrong or Skipped. The same as the
// Academy app's Attempt review; the server decides what is right.
import { useState } from 'react';
import { Link, useLocation, useParams } from 'react-router';
import { PageHeader } from '../../components/PageHeader.jsx';
import { Badge } from '../../components/ui/Badge.jsx';
import { Card } from '../../components/ui/Card.jsx';
import { Icon } from '../../components/ui/Icon.jsx';
import { StatCard } from '../../components/ui/StatCard.jsx';
import { Table } from '../../components/ui/Table.jsx';
import { Tabs } from '../../components/ui/Tabs.jsx';
import { Loading, LoadFailed } from '../../components/LoadState.jsx';
import { formatDuration, formatMark, formatPercent } from '../../lib/format.js';
import { useApi } from '../../lib/useApi.js';
import { questionText } from '../questions/questionText.js';
import { answerTabs, slowPositions } from './attemptAnswers.js';

const RESULTS = {
  right: { tone: 'success', icon: 'check', words: 'Right' },
  wrong: { tone: 'danger', icon: 'x', words: 'Wrong' },
  skipped: { tone: 'warning', icon: 'circle', words: 'Skipped' },
};

const NOTHING = {
  all: 'No questions found',
  right: 'No right answers',
  wrong: 'Nothing wrong',
  skipped: 'Nothing skipped',
};

const seconds = (ms) => (ms === null ? null : Math.round(ms / 1000));

const columns = [
  { key: 'position', header: 'No.', sortValue: (q) => q.position, render: (q) => q.position },
  {
    key: 'question',
    header: 'Question',
    sortable: false,
    render: (q) => <span className="tabular-nums">{questionText(q)}</span>,
  },
  {
    key: 'given',
    header: 'Student’s answer',
    sortable: false,
    align: 'right',
    render: (q) => <span className="font-semibold tabular-nums">{q.answerGiven ?? '—'}</span>,
  },
  {
    key: 'rightAnswer',
    header: 'Right answer',
    sortable: false,
    align: 'right',
    render: (q) => <span className="tabular-nums">{q.rightAnswer}</span>,
  },
  {
    key: 'result',
    header: 'Result',
    sortValue: (q) => RESULTS[q.result].words,
    render: (q) => {
      const { tone, icon, words } = RESULTS[q.result];
      return (
        <Badge tone={tone} icon={icon}>
          {words}
        </Badge>
      );
    },
  },
  {
    key: 'time',
    header: 'Time',
    sortValue: (q) => q.timeTakenMs,
    align: 'right',
    render: (q) => (
      <div className="flex flex-col items-end">
        <span className="tabular-nums">{formatDuration(seconds(q.timeTakenMs))}</span>
        {q.slow && <span className="text-xs text-secondary">Slow</span>}
      </div>
    ),
  },
];

export function AttemptAnswersPage() {
  const { id, assessmentId, attemptId } = useParams();
  const { state } = useLocation();
  const [filter, setFilter] = useState('all');
  const results = `/academies/${id}/assessments/${assessmentId}`;
  const { data, error, reload } = useApi(`/api/owner${results}/attempts/${attemptId}`);

  const back = (
    <Link
      to={results}
      state={state} // where the results page's own Back goes
      className="mb-4 inline-flex items-center gap-1 text-sm font-semibold text-brand hover:underline"
    >
      <Icon name="chevron-left" size={16} />
      {data ? data.attempt.assessmentName : 'Assessment results'}
    </Link>
  );

  if (error) {
    return (
      <>
        {back}
        <LoadFailed what="the answers" error={error} onRetry={reload} />
      </>
    );
  }
  if (!data) {
    return <Loading what="answers" />;
  }

  const { attempt: a, byType, questions } = data;
  const slow = slowPositions(questions);
  const rows = questions
    .filter((q) => filter === 'all' || q.result === filter)
    .map((q) => ({ ...q, slow: slow.includes(q.position) }));

  return (
    <>
      {back}
      <PageHeader
        title={a.studentName}
        subtitle={[a.assessmentName, a.levelName, a.autoSubmitted && 'Time ran out']
          .filter(Boolean)
          .join(' · ')}
        actions={
          <Link to={`/students/${a.studentId}`} className="text-sm font-semibold text-brand hover:underline">
            Open student’s page
          </Link>
        }
      />
      <div className="flex flex-col gap-6">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <StatCard label="Marks" value={formatMark(a.score, a.outOf)} />
          <StatCard label="Accuracy" value={formatPercent(a.accuracyPercent)} />
          <StatCard label="Rank in level" value={a.rank ?? '—'} />
          <StatCard label="Time taken" value={formatDuration(a.timeTakenSeconds)} />
        </div>

        <Card title="Questions and answers">
          <p className="mb-3 text-sm text-secondary">
            {byType.map((t) => `${t.typeWords}: ${t.right} of ${t.total} right`).join(' · ')}
          </p>
          <Tabs label="Show questions" tabs={answerTabs(questions)} value={filter} onChange={setFilter} />
          <div className="mt-4">
            <Table
              caption={`${a.studentName}’s answers in ${a.assessmentName}`}
              columns={columns}
              rows={rows}
              rowKey="position"
              pageLength={100}
              empty={{ icon: 'check-circle', title: NOTHING[filter] }}
            />
          </div>
        </Card>
      </div>
    </>
  );
}
