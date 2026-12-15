// AOS26: S-10 Question bank (M08). One row per level, with how many
// questions it has. No target count is shown (owner's ask, 12 Dec): just the
// questions. Open a level to add or edit.
import { Link } from 'react-router';
import { PageHeader } from '../../components/PageHeader.jsx';
import { Table } from '../../components/ui/Table.jsx';
import { Loading, LoadFailed } from '../../components/LoadState.jsx';
import { useApi } from '../../lib/useApi.js';
import { formatCount } from '../../lib/money.js';

export function QuestionBankPage() {
  const { data, error, reload } = useApi('/api/owner/questions/levels');
  const header = (
    <PageHeader
      title="Question bank"
      subtitle="The questions for each level. Open a level to add or edit them."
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
      sortValue: (r) => r.level,
      render: (l) => (
        <Link to={`/questions/${l.level}`} className="font-semibold text-brand hover:underline">
          {l.name}
        </Link>
      ),
    },
    {
      key: 'count',
      header: 'Questions',
      sortValue: (r) => r.total,
      align: 'right',
      render: (l) => <span className="font-semibold tabular-nums">{formatCount(l.total)}</span>,
    },
    {
      key: 'add',
      header: 'Addition',
      sortValue: (r) => r.addSub,
      align: 'right',
      render: (l) => <span className="tabular-nums">{formatCount(l.addSub)}</span>,
    },
    {
      key: 'mul',
      header: 'Multiply',
      sortValue: (r) => r.multiply,
      align: 'right',
      render: (l) => <span className="tabular-nums">{formatCount(l.multiply)}</span>,
    },
    {
      key: 'div',
      header: 'Divide',
      sortValue: (r) => r.divide,
      align: 'right',
      render: (l) => <span className="tabular-nums">{formatCount(l.divide)}</span>,
    },
    {
      key: 'open',
      header: <span className="sr-only">Open</span>,
      align: 'right',
      render: (l) => (
        <Link to={`/questions/${l.level}`} className="text-sm font-semibold text-brand hover:underline">
          View questions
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
