// AOS26: S-10 Question bank (M08). One row per level. Every level is 100
// questions in 10 minutes (agreed 11 Dec, no per-level settings), so the
// count shows how close each level is to 100. Open a level to add or edit.
import { Link } from 'react-router';
import { PageHeader } from '../../components/PageHeader.jsx';
import { Table } from '../../components/ui/Table.jsx';
import { ProgressBar } from '../../components/ui/ProgressBar.jsx';
import { Loading, LoadFailed } from '../../components/LoadState.jsx';
import { useApi } from '../../lib/useApi.js';
import { formatCount } from '../../lib/money.js';

export function QuestionBankPage() {
  const { data, error, reload } = useApi('/api/owner/questions/levels');
  const header = (
    <PageHeader
      title="Question bank"
      subtitle={
        data
          ? `Every level is ${data.rules.questions} questions in ${data.rules.minutes} minutes.`
          : 'Questions for each level'
      }
    />
  );
  if (error)
    return (
      <>
        {header}
        <LoadFailed what="the question bank" error={error} onRetry={reload} />
      </>
    );
  if (!data)
    return (
      <>
        {header}
        <Loading what="the question bank" />
      </>
    );

  const columns = [
    {
      key: 'level',
      header: 'Level',
      render: (l) => (
        <Link to={`/questions/${l.level}`} className="font-semibold text-brand hover:underline">
          {l.name}
        </Link>
      ),
    },
    {
      key: 'count',
      header: 'Questions',
      render: (l) => (
        <div className="min-w-48">
          <ProgressBar label={`${l.name} questions`} used={l.total} limit={data.rules.questions} />
        </div>
      ),
    },
    {
      key: 'add',
      header: 'Addition',
      align: 'right',
      render: (l) => <span className="tabular-nums">{formatCount(l.addSub)}</span>,
    },
    {
      key: 'mul',
      header: 'Multiply',
      align: 'right',
      render: (l) => <span className="tabular-nums">{formatCount(l.multiply)}</span>,
    },
    {
      key: 'div',
      header: 'Divide',
      align: 'right',
      render: (l) => <span className="tabular-nums">{formatCount(l.divide)}</span>,
    },
    {
      key: 'open',
      header: <span className="sr-only">Open</span>,
      align: 'right',
      render: (l) => (
        <Link to={`/questions/${l.level}`} className="text-sm font-semibold text-brand hover:underline">
          {l.total < data.rules.questions ? 'Add questions' : 'Open'}
        </Link>
      ),
    },
  ];

  return (
    <>
      {header}
      <Table caption="Levels" columns={columns} rows={data.levels} rowKey="level" />
    </>
  );
}
