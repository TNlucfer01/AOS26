// AOS26: the rows of an imported Excel file: which are ready, which need
// fixing and why, and which students are already there (D-90).
import { Table } from '../../../components/ui/Table.jsx';
import { Badge } from '../../../components/ui/Badge.jsx';

const RESULTS = {
  fix: { words: 'To fix', tone: 'warning' },
  there: { words: 'Already added', tone: 'neutral' },
  ready: { words: 'Ready', tone: 'success' },
};

const columns = [
  { key: 'row', header: 'Row', render: (r) => <span className="tabular-nums">{r.row}</span> },
  {
    key: 'name',
    header: 'Student',
    render: (r) => r.name || <span className="text-secondary">No name</span>,
  },
  {
    key: 'result',
    header: 'Result',
    sortValue: (r) => RESULTS[r.result].words,
    render: (r) => <Badge tone={RESULTS[r.result].tone}>{RESULTS[r.result].words}</Badge>,
  },
  {
    key: 'details',
    header: 'Details',
    sortValue: (r) => r.details.join(' '),
    render: (r) => (
      <ul className="flex flex-col gap-0.5">
        {r.details.map((d) => (
          <li key={d}>{d}</li>
        ))}
      </ul>
    ),
  },
];

/** `rows` is what importRows gives. */
export function ImportRowsTable({ rows }) {
  return (
    <Table
      caption="Rows in the file"
      columns={columns}
      rows={rows}
      rowKey="row"
      pageLength={25}
      empty={{ icon: 'check-circle', title: 'Every row was added', message: 'Nothing is left to fix.' }}
    />
  );
}
