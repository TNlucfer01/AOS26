// AOS26: the questions of one level that at least half of the students got wrong
// or skipped (D-93). A mistake in the bank shows up here first; a hard question
// does too, so the owner decides which one it is.
import { Button } from '../../components/ui/Button.jsx';
import { Card } from '../../components/ui/Card.jsx';
import { Table } from '../../components/ui/Table.jsx';
import { LoadFailed } from '../../components/LoadState.jsx';
import { useApi } from '../../lib/useApi.js';
import { formatCount } from '../../lib/money.js';
import { questionText } from './questionText.js';

/** `version` changes after an edit or a delete, so the list is asked for again. */
export function QuestionsToCheck({ level, version, onEdit }) {
  const { data, error, reload } = useApi(`/api/owner/questions/to-check?level=${level}&v=${version}`, {
    keepOld: true,
  });
  if (error) return <LoadFailed what="the questions to check" error={error} onRetry={reload} />;
  if (!data || data.questions.length === 0) return null; // nothing to check: no card

  const columns = [
    {
      key: 'question',
      header: 'Question',
      sortValue: (q) => questionText(q),
      render: (q) => <span className="font-mono tabular-nums">{questionText(q)}</span>,
    },
    {
      key: 'answer',
      header: 'Answer',
      align: 'right',
      sortValue: (q) => q.answer,
      render: (q) => <span className="font-mono font-semibold tabular-nums">{q.answer}</span>,
    },
    {
      key: 'notRight',
      header: 'Wrong or skipped',
      align: 'right',
      sortValue: (q) => q.notRightPercent,
      render: (q) => (
        <span className="flex flex-col items-end tabular-nums">
          {q.notRightPercent}%
          <span className="text-xs text-secondary">
            {formatCount(q.notRight)} of {formatCount(q.tried)}
            {q.skipped > 0 && `, ${formatCount(q.skipped)} skipped`}
          </span>
        </span>
      ),
    },
    {
      key: 'actions',
      header: <span className="sr-only">Actions</span>,
      align: 'right',
      render: (q) => (
        <Button variant="tertiary" icon="edit" aria-label="Edit question" onClick={() => onEdit(q)} />
      ),
    },
  ];
  return (
    <Card title="Questions to check">
      <p className="mb-3 text-sm text-secondary">
        At least half of the students got these wrong or skipped them. Is the question right?
      </p>
      <Table caption="Questions to check" columns={columns} rows={data.questions} />
    </Card>
  );
}
